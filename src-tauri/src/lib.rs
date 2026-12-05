use serde::{Deserialize, Serialize};
use std::{collections::HashMap, sync::Mutex, time::Duration};
use tokio_util::sync::CancellationToken;
mod backup_transport;

#[derive(Default)]
struct HttpClients(Mutex<HashMap<String, reqwest::Client>>);
#[derive(Default)]
struct TextRequests(Mutex<HashMap<String,CancellationToken>>);
#[tauri::command]
fn text_request_control(operation:String,id:String,requests:tauri::State<'_,TextRequests>)->Result<(),String>{
    if id.len()!=32||!id.bytes().all(|b|b.is_ascii_hexdigit()){return Err("Invalid request id".into());}
    let mut stored=requests.0.lock().map_err(|e|e.to_string())?;
    match operation.as_str(){
        "prepare"=>{if stored.contains_key(&id){return Err("Request already exists".into());}stored.insert(id,CancellationToken::new());},
        "cancel"=>{if let Some(token)=stored.get(&id){token.cancel();}},
        "discard"=>{if let Some(token)=stored.remove(&id){token.cancel();}},
        _=>return Err("Unknown request operation".into()),
    }
    Ok(())
}
fn http_client(cookies: bool) -> Result<reqwest::Client, String> {
    configured_http_client(cookies,false)
}
fn configured_http_client(cookies:bool,manual_redirect:bool)->Result<reqwest::Client,String>{
    reqwest::Client::builder().timeout(Duration::from_secs(30)).connect_timeout(Duration::from_secs(10))
        .redirect(if manual_redirect{reqwest::redirect::Policy::none()}else{reqwest::redirect::Policy::default()})
        .cookie_store(cookies).user_agent("LegadoTauri/3.26.1130").build().map_err(|e| e.to_string())
}
#[tauri::command]
fn clear_source_cookies(source_key: String, clients: tauri::State<'_, HttpClients>) -> Result<(), String> {
    clients.0.lock().map_err(|e| e.to_string())?.remove(&source_key);
    Ok(())
}

#[cfg(target_os = "android")]
struct JavaBridge(tauri::plugin::PluginHandle<tauri::Wry>);

#[tauri::command]
async fn source_browser(app: tauri::AppHandle, request: serde_json::Value) -> Result<serde_json::Value, String> {
    #[cfg(target_os = "android")]
    {
        use tauri::Manager;
        let mut payload = request;
        payload["operation"] = serde_json::json!("browser");
        tauri::async_runtime::spawn_blocking(move || app.state::<JavaBridge>().0.run_mobile_plugin::<serde_json::Value>("execute", serde_json::json!({ "payload": payload.to_string() })).map_err(|e| e.to_string())).await.map_err(|e| e.to_string())?
    }
    #[cfg(target_os = "ios")]
    { tauri_plugin_source_browser::open(app, request).await }
    #[cfg(not(any(target_os = "ios", target_os = "android")))]
    { let _ = (app, request); Err("Source browser requires Android or iOS".into()) }
}

#[tauri::command]
async fn java_bridge(app: tauri::AppHandle, payload: String) -> Result<serde_json::Value, String> {
    #[cfg(target_os = "android")]
    {
        use tauri::Manager;
        tauri::async_runtime::spawn_blocking(move || app.state::<JavaBridge>().0.run_mobile_plugin::<serde_json::Value>("execute", serde_json::json!({ "payload": payload })).map_err(|e| e.to_string())).await.map_err(|e| e.to_string())?
    }
    #[cfg(not(target_os = "android"))]
    { let _ = (app, payload); Err("JVM bridge is available on Android".into()) }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Request {
    url: String,
    method: Option<String>,
    headers: Option<HashMap<String, String>>,
    body: Option<String>,
    charset: Option<String>,
    source_key: Option<String>,
    cookie_jar: Option<bool>,
    response_hex: Option<bool>,
    request_id: Option<String>,
    redirect: Option<String>,
}

#[derive(Serialize)]
struct Response {
    url: String,
    body: String,
    status: u16,
    headers: HashMap<String, String>,
    #[serde(rename="setCookies")]
    set_cookies: Vec<String>,
}

#[tauri::command]
async fn fetch_text(request: Request, clients: tauri::State<'_, HttpClients>,requests:tauri::State<'_,TextRequests>) -> Result<Response, String> {
    let cancel=match &request.request_id{
        Some(id)=>requests.0.lock().map_err(|e|e.to_string())?.get(id).cloned().ok_or("Request is no longer available")?,
        None=>CancellationToken::new(),
    };
    let client = if request.cookie_jar == Some(false) { configured_http_client(false,request.redirect.as_deref()==Some("manual"))? } else {
        let mut stored = clients.0.lock().map_err(|e| e.to_string())?;
        let key = request.source_key.clone().unwrap_or_default();
        if !stored.contains_key(&key) { stored.insert(key.clone(), http_client(true)?); }
        stored[&key].clone()
    };
    cancellable_text(request,client,cancel).await
}
async fn cancellable_text(request:Request,client:reqwest::Client,cancel:CancellationToken)->Result<Response,String>{
    tokio::select!{
        biased;
        _=cancel.cancelled()=>Err("Request cancelled".into()),
        result=text_response(request,client)=>result,
    }
}
async fn text_response(request:Request,client:reqwest::Client)->Result<Response,String>{
    let url = url::Url::parse(&request.url).map_err(|e| e.to_string())?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err("Only HTTP and HTTPS URLs are supported".into());
    }
    let method = request.method.as_deref().unwrap_or("GET").parse::<reqwest::Method>().map_err(|e| e.to_string())?;
    if method != reqwest::Method::GET && method != reqwest::Method::POST && method != reqwest::Method::HEAD {
        return Err("Only GET, POST and HEAD are supported".into());
    }
    let mut builder = client.request(method, url);
    for (key, value) in request.headers.unwrap_or_default() {
        builder = builder.header(key, value);
    }
    if let Some(body) = request.body { builder = builder.body(body); }
    let mut response = builder.send().await.map_err(|e| e.to_string())?;
    let status = response.status().as_u16();
    let headers = response.headers().iter().filter_map(|(key, value)| value.to_str().ok().map(|value| (key.to_string(), value.to_string()))).collect();
    let set_cookies=response.headers().get_all(reqwest::header::SET_COOKIE).iter().filter_map(|value|value.to_str().ok().map(str::to_owned)).collect();
    let final_url = response.url().to_string();
    let content_type = response.headers().get(reqwest::header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    let charset = request.charset.as_deref().unwrap_or_else(|| content_type.split(';').find_map(|p| p.trim().strip_prefix("charset=")).unwrap_or("utf-8")).trim_matches('"');
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|e| e.to_string())? {
        if bytes.len() + chunk.len() > 20 * 1024 * 1024 { return Err("Response exceeds 20 MiB".into()); }
        bytes.extend_from_slice(&chunk);
    }
    let body = if request.response_hex == Some(true) {
        bytes.iter().map(|byte| format!("{:02x}", byte)).collect::<String>()
    } else {
        let encoding = encoding_rs::Encoding::for_label(charset.as_bytes()).unwrap_or(encoding_rs::UTF_8);
        encoding.decode(&bytes).0.into_owned()
    };
    Ok(Response { url: final_url, body, status, headers, set_cookies })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(target_os = "ios")]
    let builder = builder.plugin(tauri_plugin_source_browser::init());
    #[cfg(target_os = "android")]
    let builder = builder.plugin(tauri::plugin::Builder::<tauri::Wry>::new("java-bridge").setup(|app, api| {
        use tauri::Manager;
        let handle = api.register_android_plugin("com.suixincrazy.legado", "JavaBridgePlugin")?;
        app.manage(JavaBridge(handle));
        Ok(())
    }).build());
    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .manage(HttpClients::default())
        .manage(TextRequests::default())
        .manage(backup_transport::LanSessions::default())
        .manage(backup_transport::DavRequests::default())
        .invoke_handler(tauri::generate_handler![fetch_text, text_request_control, java_bridge, source_browser, clear_source_cookies, backup_transport::backup_transfer])
        .run(tauri::generate_context!())
        .expect("failed to run reader");
}

#[cfg(test)]
mod text_tests {
    use super::*;
    use std::{io::{Read,Write},net::TcpListener,sync::mpsc};
    fn cancel_fixture(streaming:bool){
        let listener=TcpListener::bind("127.0.0.1:0").unwrap();let address=listener.local_addr().unwrap();
        let(started,ready)=mpsc::channel();let(closed,done)=mpsc::channel();
        let server=std::thread::spawn(move||{
            let(mut socket,_)=listener.accept().unwrap();socket.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
            let mut buffer=[0u8;4096];let mut header=Vec::new();
            while !header.windows(4).any(|bytes|bytes==b"\r\n\r\n"){let count=socket.read(&mut buffer).unwrap();assert!(count>0);header.extend_from_slice(&buffer[..count]);}
            if streaming{socket.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: 1000\r\n\r\nFirst").unwrap();}
            started.send(()).unwrap();
            closed.send(match socket.read(&mut buffer){Ok(0)=>true,Err(error)=>error.kind()==std::io::ErrorKind::ConnectionReset,_=>false}).unwrap();
        });
        let cancel=CancellationToken::new();let token=cancel.clone();
        let stop=std::thread::spawn(move||{ready.recv_timeout(Duration::from_secs(5)).unwrap();token.cancel();});
        let request:Request=serde_json::from_value(serde_json::json!({"url":format!("http://{address}/articles")})).unwrap();
        let runtime=tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        let client=reqwest::Client::builder().no_proxy().timeout(Duration::from_secs(5)).build().unwrap();
        let result=runtime.block_on(cancellable_text(request,client,cancel));assert_eq!(result.err().as_deref(),Some("Request cancelled"));drop(runtime);
        assert!(done.recv_timeout(Duration::from_secs(5)).unwrap());stop.join().unwrap();server.join().unwrap();
    }
    #[test]fn cancels_text_before_headers(){cancel_fixture(false);}
    #[test]fn cancels_text_during_body(){cancel_fixture(true);}
    #[test]fn accepts_head_connectivity_without_waiting_for_a_body(){
        let listener=TcpListener::bind("127.0.0.1:0").unwrap();let address=listener.local_addr().unwrap();
        let server=std::thread::spawn(move||{let(mut socket,_)=listener.accept().unwrap();socket.set_read_timeout(Some(Duration::from_secs(5))).unwrap();let mut buffer=[0u8;4096];let count=socket.read(&mut buffer).unwrap();assert!(buffer[..count].starts_with(b"HEAD / HTTP/1.1\r\n"));socket.write_all(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 1000\r\nConnection: close\r\n\r\n").unwrap();});
        let request:Request=serde_json::from_value(serde_json::json!({"url":format!("http://{address}/"),"method":"HEAD","cookieJar":false})).unwrap();
        let runtime=tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();let client=reqwest::Client::builder().no_proxy().timeout(Duration::from_secs(5)).build().unwrap();let response=runtime.block_on(text_response(request,client)).unwrap();assert_eq!(response.status,403);assert!(response.body.is_empty());server.join().unwrap();
    }
    #[test]fn preserves_redirect_response_and_multiple_cookies(){
        let listener=TcpListener::bind("127.0.0.1:0").unwrap();let address=listener.local_addr().unwrap();
        let server=std::thread::spawn(move||{let(mut socket,_)=listener.accept().unwrap();socket.set_read_timeout(Some(Duration::from_secs(5))).unwrap();let mut buffer=[0u8;4096];socket.read(&mut buffer).unwrap();socket.write_all(b"HTTP/1.1 302 Found\r\nLocation: /finish\r\nSet-Cookie: first=one; Path=/\r\nSet-Cookie: second=two; Path=/\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").unwrap();});
        let request:Request=serde_json::from_value(serde_json::json!({"url":format!("http://{address}/login"),"cookieJar":false,"redirect":"manual"})).unwrap();
        let runtime=tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();let client=configured_http_client(false,true).unwrap();
        let response=runtime.block_on(text_response(request,client)).unwrap();assert_eq!(response.status,302);assert_eq!(response.headers.get("location").unwrap(),"/finish");assert_eq!(response.set_cookies,vec!["first=one; Path=/","second=two; Path=/"]);server.join().unwrap();
    }
}
