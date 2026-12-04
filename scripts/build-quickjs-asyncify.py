"""Rebuild the pinned JavaScript Asyncify target with Docker and GNU make."""
from pathlib import Path
import hashlib,json,re,subprocess,sys

root=Path(sys.argv[1]).resolve()
commit='df4efb9ef2cb25c417ecb57986da462d11b244ed'
assert subprocess.check_output(['git','rev-parse','HEAD'],cwd=root,text=True).strip()==commit
assert not subprocess.check_output(['git','status','--porcelain'],cwd=root,text=True).strip()
source=(root/'c/interface.c').read_text()
variant=root/'packages/variant-quickjs-singlefile-cjs-release-asyncify'
build=variant/'build/wrapper'
build.mkdir(parents=True,exist_ok=True)
definitions=re.findall(r'^([\w()* ]+[\s*]+)(QTS_\w+)(\((.*?)\)) ?\{',source,re.M)
definitions=[(kind,name) for kind,name,_,_ in definitions if 'DebugOnly' not in kind]
(build/'symbols.json').write_text(json.dumps(['_'+name for _,name in definitions]+['_malloc','_free']))
(build/'asyncify-remove.json').write_text(json.dumps([name for kind,name in definitions if 'MaybeAsync' not in kind]))
callbacks=re.findall(r'^\s*EM_JS\((.+), ?\{',source,re.M)
(build/'asyncify-imports.json').write_text(json.dumps([v.split(',')[1].strip() for v in callbacks if v.startswith('MaybeAsync')]))
makefile=variant/'Makefile'
text=makefile.read_text()
assert text.count('CFLAGS_WASM+=-s SINGLE_FILE=1')==1
text=text.replace('CFLAGS_WASM+=-s SINGLE_FILE=1','CFLAGS_WASM+=-s SINGLE_FILE=1\nCFLAGS_WASM+=-s WASM=0')
makefile.write_text(text,encoding='utf-8',newline='\n')
subprocess.run(['make','-j2','CJS','EMSDK_DOCKER_IMAGE=emscripten/emsdk@sha256:c89732ef63a56de5a96395c5a8c1c7904f7420131a045406e6fedc4cbe1cc198'],cwd=variant,check=True)
data=(variant/'dist/emscripten-module.cjs').read_bytes()
expected='61f744ab349e54ee84b3c9c67de56de0f116ffa8d0425bca97dd08fea359dedf'
actual=hashlib.sha256(data).hexdigest()
assert actual==expected,(actual,expected)
target=Path(__file__).resolve().parent.parent/'vendor/quickjs-asyncify/emscripten-module.cjs'
target.write_bytes(data)
print('Verified QuickJS Asyncify JavaScript build:',actual)
