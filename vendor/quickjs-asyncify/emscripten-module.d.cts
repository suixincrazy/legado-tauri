import type {QuickJSAsyncEmscriptenModule,EmscriptenModuleLoaderOptions} from '@jitl/quickjs-ffi-types';
declare function loader(options?:EmscriptenModuleLoaderOptions):Promise<QuickJSAsyncEmscriptenModule>;
export = loader;
