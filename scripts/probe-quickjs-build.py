from pathlib import Path
import json,re,sys

root=Path(sys.argv[1])
mode=sys.argv[2]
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
assert 'CFLAGS_WASM+=-Oz' in text
if mode.startswith('asmjs-'):
    text=text.replace('CFLAGS_WASM+=-Oz','CFLAGS_WASM+=-'+mode[6:])
    text=text.replace('CFLAGS_WASM+=-s SINGLE_FILE=1','CFLAGS_WASM+=-s SINGLE_FILE=1\nCFLAGS_WASM+=-s WASM=0')
else:
    text=text.replace('CFLAGS_WASM+=-Oz','CFLAGS_WASM+=-'+mode)
makefile.write_text(text)
print(json.dumps({'optimization':mode,'exports':len(definitions),'asyncImports':json.loads((build/'asyncify-imports.json').read_text())}))
