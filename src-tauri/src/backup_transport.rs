use serde::{Deserialize, Serialize};
use std::{collections::HashMap, fs::{self, OpenOptions}, io::{Read, Seek, SeekFrom, Write}, path::{Path, PathBuf}, time::{Duration,Instant}, sync::{Arc,Mutex,atomic::{AtomicBool,Ordering}}, net::{TcpListener,IpAddr}};
use tauri::Manager;
use tokio_util::sync::CancellationToken;

const LIMIT: u64 = 512 * 1024 * 1024;
const CHUNK: usize = 256 * 1024;
#[derive(Default)]
pub struct LanSessions(Mutex<HashMap<String,Arc<AtomicBool>>>);
#[derive(Default)]
pub struct DavRequests(Mutex<HashMap<String,CancellationToken>>);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Request {
    operation: String,
    id: Option<String>,
    directory: Option<String>,
    name: Option<String>,
    hex: Option<String>,
    offset: Option<u64>,
    url: Option<String>,
    method: Option<String>,
    headers: Option<HashMap<String, String>>,
    body: Option<String>,
    token: Option<String>,
    max_bytes: Option<u64>,
    on_progress: Option<tauri::ipc::JavaScriptChannelId>,
}
#[derive(Clone,Serialize)]
struct DownloadProgress { received:u64, total:Option<u64> }
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Response {
    status: u16,
    body: String,
    size: u64,
}
fn safe_name(value: &str) -> Result<&str, String> {
    if value.is_empty() || value.len() > 220 || value.contains(['/', '\\', ':']) || value == "." || value == ".." {
        return Err("Invalid backup filename".into());
    }
    Ok(value)
}
fn decode_hex(value: &str) -> Result<Vec<u8>, String> {
    if value.len() > CHUNK * 2 || value.len() % 2 != 0 { return Err("Invalid backup chunk size".into()); }
    value.as_bytes().chunks_exact(2).map(|pair| {
        let text = std::str::from_utf8(pair).map_err(|_| "Invalid backup chunk")?;
        u8::from_str_radix(text, 16).map_err(|_| "Invalid backup chunk".to_string())
    }).collect()
}
fn directory(app: &tauri::AppHandle, requested: Option<&str>) -> Result<PathBuf, String> {
    match requested.filter(|value| !value.is_empty()) {
        Some(value) => {
            let path = PathBuf::from(value);
            if !path.is_absolute() { return Err("Backup directory must be absolute".into()); }
            Ok(path)
        }
        None => app.path().document_dir().map(|p| p.join("Legado Backups")).map_err(|e| e.to_string()),
    }
}
fn file_info(path: &Path) -> Result<serde_json::Value, String> {
    let metadata = fs::metadata(path).map_err(|e| e.to_string())?;
    Ok(serde_json::json!({"name":path.file_name().and_then(|s|s.to_str()).unwrap_or(""),"size":metadata.len(),"modified":metadata.modified().ok().and_then(|t|t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d|d.as_millis()).unwrap_or(0)}))
}

#[tauri::command]
pub async fn backup_transfer(app: tauri::AppHandle, webview:tauri::Webview, request: Request) -> Result<Response, String> {
    let cache = app.path().app_cache_dir().map_err(|e|e.to_string())?.join("backup-transfer");
    fs::create_dir_all(&cache).map_err(|e|e.to_string())?;
    let id = request.id.as_deref().unwrap_or("backup");
    if !id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') || id.len() > 80 || id.is_empty() { return Err("Invalid transfer identifier".into()); }
    let staged = cache.join(id);
    #[cfg(target_os = "android")]
    if request.directory.as_deref().is_some_and(|value|value.starts_with("content://")) {
        let payload=serde_json::json!({"operation":"backupDirectory","action":request.operation,"directory":request.directory,"name":request.name,"staged":staged});
        let result=crate::java_bridge(app,payload.to_string()).await?;
        let body:serde_json::Value=serde_json::from_str(result["json"].as_str().ok_or("Invalid backup directory response")?).map_err(|e|e.to_string())?;
        return Ok(Response{status:200,body:body["body"].as_str().unwrap_or("").into(),size:body["size"].as_u64().unwrap_or(0)});
    }
    #[cfg(target_os = "ios")]
    if request.directory.as_deref().is_some_and(|value|value.starts_with("bookmark:")) {
        let payload=serde_json::json!({"mode":"backupDirectory","action":request.operation,"directory":request.directory,"name":request.name,"staged":staged});
        let result=tauri_plugin_source_browser::open(app,payload).await?;
        let body:serde_json::Value=serde_json::from_str(result["json"].as_str().ok_or("Invalid backup directory response")?).map_err(|e|e.to_string())?;
        return Ok(Response{status:200,body:body["body"].as_str().unwrap_or("").into(),size:body["size"].as_u64().unwrap_or(0)});
    }
    let ok = |body:String,size:u64| Ok(Response {status:200,body,size});
    match request.operation.as_str() {
        "requestPrepare" => {
            app.state::<DavRequests>().0.lock().map_err(|e|e.to_string())?.insert(id.into(),CancellationToken::new());
            ok(String::new(),0)
        }
        "requestCancel" => {
            if let Some(cancel)=app.state::<DavRequests>().0.lock().map_err(|e|e.to_string())?.get(id){cancel.cancel();}
            ok(String::new(),0)
        }
        "lanStop" => {
            if let Some(stop)=app.state::<LanSessions>().0.lock().map_err(|e|e.to_string())?.remove(id){stop.store(true,Ordering::Relaxed);}
            ok(String::new(),0)
        }
        "lanStart" => {
            let token=request.token.ok_or("Missing LAN session token")?;
            if token.len()!=32||!token.bytes().all(|b|b.is_ascii_hexdigit()){return Err("Invalid LAN session token".into());}
            let size=fs::metadata(&staged).map_err(|e|e.to_string())?.len();if !(17..=32*1024*1024).contains(&size){return Err("LAN backup exceeds 32 MiB".into());}
            let hosts:Vec<String>=if_addrs::get_if_addrs().map_err(|e|e.to_string())?.into_iter().filter_map(|interface|match interface.ip(){IpAddr::V4(ip) if ip.is_private()&&!ip.is_loopback()=>Some(ip.to_string()),_=>None}).collect();
            if hosts.is_empty(){return Err("未找到可用的局域网地址".into());}
            let listener=TcpListener::bind("0.0.0.0:0").map_err(|e|e.to_string())?;
            let port=listener.local_addr().map_err(|e|e.to_string())?.port();listener.set_nonblocking(true).map_err(|e|e.to_string())?;
            let stop=Arc::new(AtomicBool::new(false));
            app.state::<LanSessions>().0.lock().map_err(|e|e.to_string())?.insert(id.into(),stop.clone());
            std::thread::spawn(move||{
                let start=Instant::now();
                while !stop.load(Ordering::Relaxed)&&start.elapsed()<Duration::from_secs(300){
                    let Ok((mut stream,_))=listener.accept()else{std::thread::sleep(Duration::from_millis(100));continue;};
                    let _=stream.set_read_timeout(Some(Duration::from_secs(5)));let _=stream.set_write_timeout(Some(Duration::from_secs(30)));
                    let mut bytes=[0u8;8192];let mut count=0;
                    while count<bytes.len(){match stream.read(&mut bytes[count..]){Ok(0)|Err(_)=>break,Ok(n)=>count+=n}if bytes[..count].windows(4).any(|part|part==b"\r\n\r\n"){break;}}
                    let line=String::from_utf8_lossy(&bytes[..count]);
                    if !line.starts_with(&format!("GET /backup/{token} HTTP/1.")){let _=stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");continue;}
                    if let Ok(mut file)=fs::File::open(&staged){
                        let header=format!("HTTP/1.1 200 OK\r\nContent-Length: {size}\r\nContent-Type: application/octet-stream\r\nCache-Control: no-store\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n");
                        if stream.write_all(header.as_bytes()).is_ok(){let _=std::io::copy(&mut file,&mut stream);}
                    }
                }
                let _=fs::remove_file(staged);
            });
            ok(serde_json::json!({"hosts":hosts.into_iter().take(8).collect::<Vec<_>>(),"port":port}).to_string(),size)
        }
        "write" => {
            let offset=request.offset.unwrap_or(0);
            let bytes=decode_hex(request.hex.as_deref().unwrap_or(""))?;
            if offset + bytes.len() as u64 > LIMIT { return Err("Backup exceeds 512 MiB".into()); }
            let mut file=OpenOptions::new().write(true).create(offset==0).truncate(offset==0).open(&staged).map_err(|e|e.to_string())?;
            if offset>0 && file.metadata().map_err(|e|e.to_string())?.len()!=offset { return Err("Backup chunk is out of sequence".into()); }
            file.seek(SeekFrom::Start(offset)).map_err(|e|e.to_string())?;
            file.write_all(&bytes).map_err(|e|e.to_string())?;
            ok(String::new(),offset+bytes.len() as u64)
        }
        "read" => {
            let mut file=fs::File::open(&staged).map_err(|e|e.to_string())?;
            let size=file.metadata().map_err(|e|e.to_string())?.len();
            file.seek(SeekFrom::Start(request.offset.unwrap_or(0))).map_err(|e|e.to_string())?;
            let mut data=vec![0u8;CHUNK];let count=file.read(&mut data).map_err(|e|e.to_string())?;
            ok(data[..count].iter().map(|b|format!("{b:02x}")).collect(),size)
        }
        "discard" => {
            app.state::<DavRequests>().0.lock().map_err(|e|e.to_string())?.remove(id);
            if staged.exists(){fs::remove_file(&staged).map_err(|e|e.to_string())?;} ok(String::new(),0)
        }
        "localList" | "legacyList" => {
            let root=directory(&app,request.directory.as_deref())?;fs::create_dir_all(&root).map_err(|e|e.to_string())?;
            let mut files=Vec::new();
            for item in fs::read_dir(&root).map_err(|e|e.to_string())? {
                let path=item.map_err(|e|e.to_string())?.path();
                if path.is_file()&&path.file_name().and_then(|n|n.to_str()).is_some_and(|n|if request.operation=="legacyList"{["myBookShelf.json","myBookSource.json","myBookReplaceRule.json"].contains(&n)}else{n.starts_with("backup")&&n.ends_with(".zip")}){files.push(file_info(&path)?);}
            }
            ok(serde_json::json!({"directory":root,"files":files}).to_string(),0)
        }
        "localSave" | "localLoad" | "localDelete" => {
            let root=directory(&app,request.directory.as_deref())?;
            let name=safe_name(request.name.as_deref().unwrap_or(""))?;
            let target=root.join(name);
            if request.operation=="localDelete" {fs::remove_file(target).map_err(|e|e.to_string())?;return ok(String::new(),0);}
            if request.operation=="localLoad" {
                let size=fs::metadata(&target).map_err(|e|e.to_string())?.len();
                if size>LIMIT{return Err("Backup exceeds 512 MiB".into());}
                fs::copy(target,&staged).map_err(|e|e.to_string())?;return ok(String::new(),size);
            }
            fs::create_dir_all(&root).map_err(|e|e.to_string())?;
            let pending=root.join(format!(".{id}.tmp"));
            let size=fs::copy(&staged,&pending).map_err(|e|e.to_string())?;
            // Replacement is atomic on the mobile platforms; retain the previous file on failure.
            fs::rename(&pending,&target).map_err(|e| {let _=fs::remove_file(&pending);e.to_string()})?;
            ok(target.to_string_lossy().to_string(),size)
        }
        "request" => {
            let cancel=app.state::<DavRequests>().0.lock().map_err(|e|e.to_string())?.get(id).cloned().unwrap_or_default();
            let progress=request.on_progress.as_ref().map(|channel|channel.channel_on(webview));
            webdav_request(request,staged,cancel,progress).await
        }
        _ => Err("Unknown backup operation".into()),
    }
}

async fn webdav_request(request:Request,staged:PathBuf,cancel:CancellationToken,progress:Option<tauri::ipc::Channel<DownloadProgress>>)->Result<Response,String> {
    tokio::select! {
        biased;
        _=cancel.cancelled()=>Err("WebDAV request cancelled".into()),
        result=async {
            let url=url::Url::parse(request.url.as_deref().unwrap_or("")).map_err(|_|"Invalid WebDAV URL")?;
            if !matches!(url.scheme(),"http"|"https")||!url.username().is_empty()||url.password().is_some(){return Err("Invalid WebDAV URL".into());}
            let method=request.method.as_deref().unwrap_or("PROPFIND");
            if !matches!(method,"PROPFIND"|"MKCOL"|"PUT"|"GET"|"DELETE"|"HEAD"){return Err("Unsupported WebDAV method".into());}
            let limit=request.max_bytes.unwrap_or(LIMIT);
            if limit==0||limit>LIMIT{return Err("Invalid download size limit".into());}
            let mut client=reqwest::Client::builder().timeout(Duration::from_secs(300)).connect_timeout(Duration::from_secs(15)).redirect(reqwest::redirect::Policy::none());
            if request.max_bytes.is_some(){client=client.no_gzip();}
            let client=client.build().map_err(|_|"Could not create WebDAV connection")?;
            let mut builder=client.request(method.parse::<reqwest::Method>().map_err(|_|"Invalid method")?,url);
            for(key,value)in request.headers.unwrap_or_default(){builder=builder.header(key,value);}
            if method=="PUT" {
                let file=tokio::fs::File::open(&staged).await.map_err(|e|e.to_string())?;
                let size=file.metadata().await.map_err(|e|e.to_string())?.len();
                builder=builder.header(reqwest::header::CONTENT_LENGTH,size).body(reqwest::Body::wrap_stream(tokio_util::io::ReaderStream::new(file)));
            }else if let Some(body)=request.body{builder=builder.body(body);}
            let mut response=builder.send().await.map_err(|e|if e.is_timeout(){"WebDAV connection timed out"}else{"WebDAV connection failed; check the address, network and certificate"}.to_string())?;
            let status=response.status().as_u16();
            if method=="GET"&&response.status().is_success(){
                if request.max_bytes.is_some()&&(status!=200||response.headers().contains_key(reqwest::header::CONTENT_RANGE)||response.headers().get(reqwest::header::CONTENT_ENCODING).is_some_and(|v|v.to_str().map_or(true,|s|!s.eq_ignore_ascii_case("identity")))){return Err("Server did not return a complete original file".into());}
                let total=match response.headers().get(reqwest::header::CONTENT_LENGTH){
                    Some(value)=>{let text=value.to_str().map_err(|_|"Invalid download length")?;if text.is_empty()||!text.bytes().all(|b|b.is_ascii_digit()){return Err("Invalid download length".into());}Some(text.parse::<u64>().map_err(|_|"Invalid download length")?)},None=>None
                };
                if total.is_some_and(|size|size>limit){return Err("Download exceeds size limit".into());}
                let report=|received|{if let Some(channel)=&progress{let _=channel.send(DownloadProgress{received,total});}};
                report(0);let mut last_report=Instant::now();
                let mut file=fs::File::create(&staged).map_err(|e|e.to_string())?;let mut size=0;
                while let Some(chunk)=response.chunk().await.map_err(|_|"WebDAV download interrupted")?{
                    if chunk.len()as u64>limit-size{return Err("Download exceeds size limit".into());}
                    size+=chunk.len()as u64;
                    if total.is_some_and(|length|size>length){return Err("Download length mismatch".into());}
                    file.write_all(&chunk).map_err(|e|e.to_string())?;
                    if last_report.elapsed()>=Duration::from_millis(80){report(size);last_report=Instant::now();}
                }
                if total.is_some_and(|length|size!=length){return Err("Download is incomplete".into());}report(size);
                return Ok(Response{status,body:String::new(),size});
            }
            let mut bytes=Vec::new();
            while let Some(chunk)=response.chunk().await.map_err(|_|"WebDAV response interrupted")?{
                if bytes.len()+chunk.len()>8*1024*1024{return Err("WebDAV directory response is too large".into());}bytes.extend_from_slice(&chunk);
            }
            Ok(Response{status,body:String::from_utf8_lossy(&bytes).to_string(),size:bytes.len()as u64})
        }=>result,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]fn rejects_paths_and_bad_chunks(){
        assert!(safe_name("../backup.zip").is_err());assert!(safe_name("C:\\backup.zip").is_err());assert!(safe_name("backup测试.zip").is_ok());
        assert_eq!(decode_hex("00ff807f").unwrap(),vec![0,255,128,127]);assert!(decode_hex("abg0").is_err());assert!(decode_hex("abc").is_err());
    }
    #[test]fn cancels_a_webdav_response_before_headers_arrive(){
        use std::sync::mpsc;
        let listener=TcpListener::bind("127.0.0.1:0").unwrap();
        let address=listener.local_addr().unwrap();
        let (started,ready)=mpsc::channel();let (closed,done)=mpsc::channel();
        let server=std::thread::spawn(move||{
            let (mut socket,_)=listener.accept().unwrap();socket.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
            let mut buffer=[0u8;4096];let mut header=Vec::new();
            while !header.windows(4).any(|bytes|bytes==b"\r\n\r\n"){let count=socket.read(&mut buffer).unwrap();assert!(count>0);header.extend_from_slice(&buffer[..count]);}
            started.send(()).unwrap();
            let stopped=match socket.read(&mut buffer){Ok(0)=>true,Err(error)=>error.kind()==std::io::ErrorKind::ConnectionReset,_=>false};
            closed.send(stopped).unwrap();
        });
        let cancel=CancellationToken::new();let token=cancel.clone();
        let stop=std::thread::spawn(move||{ready.recv_timeout(Duration::from_secs(5)).unwrap();token.cancel();});
        let request:Request=serde_json::from_value(serde_json::json!({"operation":"request","method":"GET","url":format!("http://{address}/backup.zip")})).unwrap();
        let runtime=tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        let result=runtime.block_on(webdav_request(request,PathBuf::new(),cancel,None));
        assert_eq!(result.err().as_deref(),Some("WebDAV request cancelled"));drop(runtime);
        assert!(done.recv_timeout(Duration::from_secs(5)).unwrap());stop.join().unwrap();server.join().unwrap();
    }
    fn download_fixture(headers:&str,body:&[u8],limit:u64)->(Result<Response,String>,Vec<u8>){
        let listener=TcpListener::bind("127.0.0.1:0").unwrap();let address=listener.local_addr().unwrap();
        let reply=[headers.as_bytes(),body].concat();
        let server=std::thread::spawn(move||{
            let (mut socket,_)=listener.accept().unwrap();socket.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
            let mut buffer=[0u8;4096];let mut request=Vec::new();
            while !request.windows(4).any(|bytes|bytes==b"\r\n\r\n"){let count=socket.read(&mut buffer).unwrap();assert!(count>0);request.extend_from_slice(&buffer[..count]);}
            let _=socket.write_all(&reply);
        });
        let path=std::env::temp_dir().join(format!("legado-bounded-download-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        let request:Request=serde_json::from_value(serde_json::json!({"operation":"request","method":"GET","url":format!("http://{address}/Archive.zip"),"maxBytes":limit})).unwrap();
        let runtime=tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        let result=runtime.block_on(webdav_request(request,path.clone(),CancellationToken::new(),None));server.join().unwrap();
        let bytes=fs::read(&path).unwrap_or_default();if path.exists(){fs::remove_file(path).unwrap();}(result,bytes)
    }
    #[test]fn streams_a_bounded_native_download(){
        let(result,bytes)=download_fixture("HTTP/1.1 200 OK\r\nContent-Length: 4\r\nConnection: close\r\n\r\n",b"PK34",5);
        assert_eq!(result.unwrap().size,4);assert_eq!(bytes,b"PK34");
        let(result,bytes)=download_fixture("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n",b"2\r\nPK\r\n2\r\n34\r\n0\r\n\r\n",5);
        assert_eq!(result.unwrap().size,4);assert_eq!(bytes,b"PK34");
    }
    #[test]fn rejects_native_lengths_and_stops_oversized_streams(){
        let(result,bytes)=download_fixture("HTTP/1.1 200 OK\r\nContent-Length: 6\r\nConnection: close\r\n\r\n",b"",5);
        assert!(result.is_err());assert!(bytes.is_empty());
        let(result,bytes)=download_fixture("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n",b"3\r\n123\r\n3\r\n456\r\n0\r\n\r\n",5);
        assert!(result.is_err());assert!(bytes.len()<=5);
        let(result,_)=download_fixture("HTTP/1.1 200 OK\r\nContent-Length: 4\r\nConnection: close\r\n\r\n",b"12",5);
        assert!(result.is_err());
    }
    #[test]fn rejects_native_partial_encoded_files_and_does_not_follow_redirects(){
        for header in ["HTTP/1.1 206 Partial Content\r\nContent-Length: 2\r\n", "HTTP/1.1 200 OK\r\nContent-Length: 2\r\nContent-Range: bytes 0-1/9\r\n", "HTTP/1.1 200 OK\r\nContent-Length: 2\r\nContent-Encoding: gzip\r\n"]{
            let(result,bytes)=download_fixture(&format!("{header}Connection: close\r\n\r\n"),b"PK",5);
            assert!(result.is_err());assert!(bytes.is_empty());
        }
        let(result,bytes)=download_fixture("HTTP/1.1 302 Found\r\nLocation: http://127.0.0.1:1/private.zip\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",b"",5);
        assert_eq!(result.unwrap().status,302);assert!(bytes.is_empty());
    }
}
