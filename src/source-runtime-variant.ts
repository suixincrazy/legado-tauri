import type {QuickJSAsyncVariant} from '@jitl/quickjs-ffi-types';
import {QuickJSAsyncFFI} from '@jitl/quickjs-singlefile-cjs-release-asyncify/ffi';
import loader from '../vendor/quickjs-asyncify/emscripten-module.cjs';

// This build preserves Asyncify host calls without WebKit's WASM compiler path.
const variant:QuickJSAsyncVariant={type:'async',importFFI:async()=>QuickJSAsyncFFI,importModuleLoader:async()=>loader};
export default variant;
