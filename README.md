# w-serv-hapi
A wrapper hapi for data control and synchronization between nodejs and browser.

![language](https://img.shields.io/badge/language-JavaScript-orange.svg) 
[![npm version](http://img.shields.io/npm/v/w-serv-hapi.svg?style=flat)](https://npmjs.org/package/w-serv-hapi) 
[![license](https://img.shields.io/npm/l/w-serv-hapi.svg?style=flat)](https://npmjs.org/package/w-serv-hapi) 
[![npm download](https://img.shields.io/npm/dt/w-serv-hapi.svg)](https://npmjs.org/package/w-serv-hapi) 
[![npm download](https://img.shields.io/npm/dm/w-serv-hapi.svg)](https://npmjs.org/package/w-serv-hapi) 
[![jsdelivr download](https://img.shields.io/jsdelivr/npm/hm/w-serv-hapi.svg)](https://www.jsdelivr.com/package/npm/w-serv-hapi)

## 定位
以Hapi提供前端呼叫後端函數與資料表同步之伺服端及前端套件

## 何時用 / 不適用
- 適用:
  - 要直接起一個Hapi伺服器(`WServHapiServer`),讓前端(`WServHapiClient`)像呼叫函數一樣呼叫後端函數(`kpFunExt`)
  - 要讓前端經 `authorizeExec` 授權操作資料表(`useDbOrm`、`kpOrm`);經 `kpOrm` 之ORM實例寫入 `tableNamesSync` 所列之表時,前端自動收到最新資料(前端須有該表之 `select` 權限)
- 不適用:
  - 伺服器不是Hapi或要自備通訊物件:用 `w-serv-webdata`
  - 只需前後端之函數呼叫與檔案傳輸:用 `w-conver-hapi`
  - 只需伺服端向前端廣播:用 `w-serv-broadcast`
  - 資料表寫入之稽核欄位、輸入檢查與多人編輯控制:用 `w-serv-orm`
  - 由套件代為驗證token:本套件只呼叫使用端注入之驗證函數(見〈Identity verification〉)

## API 一覽
<!-- wpt:api:start -->

| 名稱 | 參數 | 說明 |
| --- | --- | --- |
| WServHapiClient | [opt], [opt.url], [opt.apiName], [opt.useWaitToken], [opt.getToken], [opt.tokenTimeoutMs], [opt.tokenType], [opt.sizeSlice], [opt.timeout], [opt.retryMain], [opt.retryUpload], [opt.retryDownload], [opt.getServerMethods], [opt.recvData], [opt.getRefreshState], [opt.getRefreshTable], [opt.getBeforeUpdateTableTags], [opt.getAfterUpdateTableTags], [opt.logDetail], [opt.funLog], [opt.onTrace], [opt.useShowLog], [opt.debug] | Hapi瀏覽器端之資料控制與同步器 |
| WServHapiServer | [opt], [opt.port], [opt.host], [opt.corsOrigins], [opt.useInert], [opt.pathStaticFiles], [opt.apis], [opt.apiName], [opt.pathUploadTemp], [opt.tokenType], [opt.sizeSlice], [opt.sizeMsg], [opt.maxNodes], [opt.maxConns], [opt.maxSizeUpload], [opt.delayForSlice], [opt.verifyConn], [opt.checkTimeoutMs], [opt.maxClients], [opt.getUserIdByToken], [opt.sysFuncsPublic], [opt.useDbOrm], [opt.kpOrm], [opt.operOrm], [opt.authorizeExec], [opt.tableNamesExec], [opt.methodsExec], [opt.tableNamesSync], [opt.kpFunExt], [opt.fpTableTags], [opt.genTag], [opt.logDetail], [opt.funLog], [opt.onTrace], [opt.useShowLog], [opt.debug] | Hapi伺服器端之資料控制與同步器 |

<!-- wpt:api:end -->

## Parts
`w-serv-hapi` includes 2 parts: 
* `w-serv-hapi-server`: for nodejs server
* `w-serv-hapi-client`: for nodejs and browser client

## Address of the service
The frontend option `url` is the path where the service is, **without the file name of the page**. A page which is served from the same place as the service can take it from its own address:

```alias
url: window.location.origin + window.location.pathname.replace(/[^/]*$/, ''),
```

It gives `https://example.com/app/` for a page opened as `https://example.com/app/` or as `https://example.com/app/index.html`. The last part of the path is taken as a file name when it does not end with `/`, as for the relative links of the page; when that part is not a file name (for example with a router which changes the path of the page), give a fixed `url`.

A `url` which is given but is not an `http:` or `https:` address, or which has a query, a fragment, a username or a password, throws when the frontend is constructed. When it is not given, `http://localhost:8080` is used.

On the server, `port` and `host` decide where the service listens. Without `host` it listens on every network interface, so other computers can connect to it. Give `host: '127.0.0.1'` when only programs on the same computer use the service (for example behind a reverse proxy on that computer). A `host` which is given but is not a non-blank string throws when the server is constructed; an address which this computer does not have makes `ready` reject.

## Identity verification
`w-serv-hapi` does not verify tokens. It only calls the functions you inject at each gate; when a function is not injected, the default is to allow or to treat the caller as having no identity (`verifyConn` not given allows every connection, `getUserIdByToken` defaults to returning an empty string). You must verify completely on your own:
* `verifyConn`: verifies the token of the connection (the user exists in your system, is enabled, and is authorized by the deployer). It is called on every communication route (including upload and download) and on the routes of `opt.apis` whose `gate` is `'login'`, before the body of the request is read. Only a result which is strictly `true` passes. When it is not given (or its name is misspelled), every request is accepted, and one notice is printed at construction: `[w-serv-hapi] no verification is set, anyone who can connect can use this service; set opt.verifyConn to require it`. Give `verifyConn: () => true` when the service is public on purpose.
* `getUserIdByToken`: resolves the executing identity from the token the frontend sends (the value of the frontend `getToken`, carried in the fixed key `__sysToken__` of every request, including the polling of the realtime synchronization; the polling of a frontend component published earlier carries no token, is treated as having no identity, and is not looked up). **This is the step that verifies the identity**, so it must be as complete as `verifyConn`: do not only decode the token or only look up the id. The token of this function comes from the request body, a different source than the one `verifyConn` verifies, so both identities must be fully verified.
* `authorizeExec`: authorizes table operations (denied by default; allow by an explicit whitelist of methods).
* **Time limit**: `verifyConn`, `getUserIdByToken` and `authorizeExec` must finish within `checkTimeoutMs` (default 10000 milliseconds, counted for each call). A check which throws, rejects or does not finish in time is refused and reported by one `error` event. The limit works only when the function returns a promise: a synchronous function can not be interrupted.
* **What the frontend `getToken` can return**: a string or a finite number (sent as its text), or a promise of one of them (or any other object which can be awaited). Return an empty string, `undefined` or `null` when there is no token. Do not return a value of another type: `getUserIdByToken` gets an empty string for it. The token is also sent in a header, so it can contain only the characters which an HTTP header can carry (the tab, `0x20` to `0x7E`, `0x80` to `0xFF`): with any other character the request is not sent and fails with `invalid token from opt.getToken: must contain only characters allowed in an HTTP header`. Encode such a token, for example with `encodeURIComponent`.
* **Time limit of the frontend `getToken`**: a promise returned by `getToken` is waited for at most `tokenTimeoutMs` (frontend option, default 10000 milliseconds, counted for each call). `getToken` is called twice for a request. When the token for the data is not ready in time, that polling is skipped with one `error` event `{ msg: '[sys:polling] error', err }`, and that call of a function is rejected; `err` and the rejected value are an `Error` with the message `getToken timeout`. When the token for the header is not ready in time, that attempt fails with one `error` event and is retried as usual (`retryMain` and the like). `getToken` is called again at the next attempt, the next polling and the next call. The limit does not cover the waiting of `useWaitToken: true`: a promise which is never settled there keeps the frontend waiting and nothing is reported.
* `apis`: every route declares by its key `gate` who verifies it (see *Routes in `opt.apis`*). `kpFunExt` functions do not pass through `authorizeExec`: guard each of them yourself, including role or membership checks at the function level.
* `sysFuncsPublic`: decides which system functions (`[sys:getFuncList]`, `[sys:getTableTags]`, `[sys:polling]`) may be called without an identity (see Upgrade Notes).

## Routes in `opt.apis`
Each element of `opt.apis` is a hapi route (`method`, `path`, `handler`, `options`) with one more key, `gate`:

| `gate` | who can use the route |
| --- | --- |
| `'public'` | anyone. It means "not verified by `w-serv-hapi`", not "needs no verification": a handler which verifies by itself also uses this value. hapi reads the body before the handler runs, up to `options.payload.maxBytes` of the route (1 MB when not set) |
| `'login'` | requests which pass `verifyConn`, called with `apiType: 'apis'` and the same keys as on the communication routes, before the body is read (everyone when `verifyConn` is not given) |
| `{ check: fn }` | requests which pass `fn`, a function of this route, called with `{ token, method, path, req }` before the body is read (`path` is the one declared by the route; the requested one is `req.path`). `verifyConn` is not called for this route |

```alias
apis: [
    { method: 'GET', path: '/health', gate: 'public', handler: () => ({ status: 'ok' }) },
    { method: 'GET', path: '/version', gate: 'login', handler: () => ({ version: '1.0.0' }) },
    {
        method: 'POST',
        path: '/import',
        gate: {
            check: ({ req }) => req.headers['x-import-key'] === keyImport ? true : { reply: { status: 403, body: { msg: 'not allowed' } } },
        },
        handler: (req) => importRows(req.payload),
    },
],
```

The result of `check` decides the request: `true` passes; `{ reply: { status, body, headers } }` is sent as the reply, where `status` is 200 or from 400 to 599 and `body` is a plain object; any other value, a throw, a rejection, or a promise which is not settled within `checkTimeoutMs` is refused with 401. The handler is called only when the request passes. `req.payload` is not available in `check`, because the body is not read yet. The details are in the README of `w-serv-gate`, section 〈由路由自己檢查〉.

The routes are checked and registered by `w-serv-gate`. A route without `gate`, or with a setting which can not be used (for example `options` as a function, `config`, `options.ext.onPreAuth`, `options.cors.origin`; all of them are listed in the README of `w-serv-gate`, section 〈路由之宣告〉), throws when the server is constructed. Routes with a missing or wrong `gate` are all listed in one message, for any other problem only the first route is named, and `defs[<i>]` is `opt.apis[<i>]`: `route: invalid defs[0].gate: must be 'public', 'login', { can: a non-empty string } or { check: a function } (GET /a)`. `opt.can` and `opt.allowedOrigins`, which these messages may mention, are not options of `w-serv-hapi`: only the three values above can be used, and cross-origin access is always set by `opt.corsOrigins`. A path which conflicts with another route is rejected when the server starts (`ready` rejects).

The routes are copied when the server is constructed: plain objects and arrays are copied level by level, at most 6 levels, where the object of the route is the first one. What is deeper, and what is not a plain object (an instance of a class, `Date`, `Map` and so on), is the original object: do not change it before `ready` is finished.

A handler object of `@hapi/inert`, `handler: { directory: ... }` or `handler: { file: ... }`, can be used whatever `opt.useInert` is: `useInert` only decides whether the files of `pathStaticFiles` are served to everyone. A relative path given there is resolved with the working directory at the time of the construction, and so is `pathStaticFiles`: changing the working directory afterwards does not change which files are served. To use `h.file` in a handler function with `useInert: false`, register `@hapi/inert` on the server returned by `getServer` right after the construction; it is not registered twice.

A failure on these routes is answered with a fixed JSON body `{ err, code }` which never contains the text of the error:

| Case | Status | `code` | `error` event |
| --- | --- | --- | --- |
| `gate: 'login'` and the result of `verifyConn` is not `true` (the reply has `www-authenticate: Bearer`) | 401 | `unauthorized` | none; one when `verifyConn` throws, rejects or is not finished in time |
| `gate: { check }` and the result is neither `true` nor a valid `{ reply }` | 401 | `unauthorized` | none; one when `check` throws, rejects or is not finished in time |
| repeated `Host` header, or a `Host` different from the host of the request target | 403 | `badHost` | none |
| malformed `Cookie` header, invalid JSON, damaged compressed body, `options.validate` not passed | 400 | `badRequest` | none |
| `Content-Type` not accepted | 415 | `badMediaType` | none |
| body larger than the limit, sent with `content-length` (without it the connection is closed and no reply is sent) | 413 | `bodyTooLarge` | none |
| body not received in time | 408 | `bodyTimeout` | none |
| `options.payload.output: 'stream'` and the request has no `content-length` | 411 | `lengthRequired` | none |
| `options.payload.output: 'stream'` and the body is compressed (not checked with `options.payload.parse: false`: the handler gets the body as it was sent) | 415 | `badMediaType` | none |
| the handler throws or rejects, or returns an `Error` or `undefined` | 500 | `handlerError` | one |
| the returned value can not be serialized | 500 | `badResponse` | one |
| `options.timeout.server` exceeded | 503 | `unavailable` | one |
| 4xx Boom from the handler (only the headers `retry-after`, `allow` and `connection: close` are kept) | that of the Boom | by the status, for example `notFound` | none |
| 5xx Boom from the handler | 503 stays 503 (`retry-after` is kept), any other becomes 500 | `unavailable`, `handlerError` | one |

* To choose the body or the status yourself (including 501, 502 and 504), reply with `h.response(...).code(n)` in the handler: it is sent as is and emits no event. `h.abandon` and `h.close` are not supported, use `h.response(<stream>)`.
* A client which is still sending its body when the request is refused may only see the connection closed.
* An `onPreResponse` extension of your own (`server.ext`) is not called for these failures when it is registered after `ready`. When it is registered right after the construction, it receives the Boom; if it replaces the Boom with a normal response, that response is sent and no `error` event is emitted.
* Routes you add to the server returned by `getServer` are not checked and not verified: they behave as in hapi, and so do static files, preflight requests and requests without a body which match no route. A request which has a body and matches no route gets the same 404 as in hapi (400 when the path can not be decoded), but before its body is received, and the connection is closed.
* The folder `pathUploadTemp` and everything in it is not served by the static route (`useInert: true`), whether or not it is inside `pathStaticFiles`: the reply is the same as for a file which does not exist. The other static files are served as usual. To give an uploaded file to a browser, use the `download` event.
* A request whose body is followed by more content which is not valid HTTP gets 400 (or the reply with which that route refuses it), and the service keeps working. This holds for every route of the server.

## Retries, number of arguments and stopping
* A request whose transfer fails is sent again `retryMain` times (frontend option, default 3). **A retry runs the backend function once more**: when only the reply was lost, the function has already finished. For an operation which must not run twice, make it safe to repeat, or set `retryMain: 0`.
* A call takes at most 1000 arguments (for every function); more are refused with `invalid input: must be an array with at most 1000 elements`. Give many values as one array.
* `stop` of the server sends the waiting replies of uploaded slices at once and waits for the merges in progress and for the requests in progress, about 5 seconds in total. When the merges are not finished in time, one `error` event is emitted and `stop` is fulfilled; the merge is not interrupted.

## Adding tables at run time
With `useDbOrm: true`, tables can be added while the server is running: put the ORM instance into the same `kpOrm` object which was given at construction, then call `addTables` of the instance returned by `getInstWConverServer()`. Frontends which are online get the new functions and the data without reloading.

```alias
//server: kpOrm is the object given to WServHapiServer
kpOrm.tabC = new WOrm({ url: './db.json', db: 'demo', cl: 'tabC' })
let inst = await srv.getInstWConverServer()
inst.addTables({ tableNamesExec: ['tabC'], tableNamesSync: ['tabC'] })

//frontend: the object given to getServerMethods gets tabC.select and the others, and this event is emitted
cli.on('addServerMethods', ({ names }) => {
    console.log(names) // [ 'tabC.select', 'tabC.insert', 'tabC.save', 'tabC.del' ]
})
```

* `authorizeExec` must know the new table, otherwise its functions are refused.
* `getServerMethods` is still called once: keep the object it receives, a copy of it does not get the new functions.
* Tables added this way are not remembered: give them at construction when the server starts again.
* `addTables` belongs to `w-serv-webdata`. Its checks, its error messages and the way the frontends are updated are in the README of `w-serv-webdata`, section 〈Adding tables at run time〉.

## Diagnostic output
`w-serv-hapi` writes its own diagnostic output through the shared diagnostic module of `wsemi` (`getDiag`; rule R-DIAG-01 in the `wsemi` repository, cross-package spec *Diagnostic output and masking*) and implements no masking of its own. The options `logDetail` and `funLog` (server and frontend) are read once by `w-serv-hapi`, apply to its own output, and are handed to `w-serv-webdata` and `w-conver-hapi`, so one pair of options controls the diagnostic output of the three packages. A value of the wrong type is treated as not given. What `w-serv-webdata` prints by default (a fixed label and a summary without data values, user ids, tokens or error text), what `logDetail: true` restores, which credentials are masked as `***`, and the limits are defined by `w-serv-webdata` (see its README, *Diagnostic output*); `w-serv-hapi` follows the same interface for its own output, which is of three kinds:
* **The content of an `error` event when nobody listens to the `error` event of the returned object** (it includes errors forwarded from the layers below and values rejected by your functions, such as `getUserIdByToken`, and on the frontend the value thrown or rejected by `getToken`). By default it prints only a fixed label and a safe summary, never the error text or any value you supplied: `console.error('[w-serv-hapi] error', { from: 'downstream', errType: 'Error', errCode: 'ECONNREFUSED' })`. `from` is a fixed word for the source (server: `downstream` for the layers below, `route` for the routes of `opt.apis`, `verifyConn` for a `verifyConn` which throws, rejects or is not finished in time on these routes, `clear` for releasing the downstream resources, `start` for a failed start, `stop` for a failed stop; frontend: `getToken`, `startSync`), `errType` is the error class (`string`, `object`, ... for other values) and `errCode` is a system or Node error code from a fixed whitelist (for example `EADDRINUSE`), present only when the error has one.
* **The report of a synchronous throw of your own `error` listener**: `wsemi`'s `evEmit` catches it, so the process does not crash and `ready` / `stop` are not affected. By default: `console.error('[wsemi w-serv-hapi] listener threw', { errType: 'Error' })`, never the thrown value. `logDetail: true` prints `{ event, err }` instead, with `err` (the value your listener threw) masked as below.
* **The notice when `verifyConn` is not given** (server): `console.warn('[w-serv-hapi] no verification is set, anyone who can connect can use this service; set opt.verifyConn to require it', { fn: 'w-serv-hapi', reason: 'noVerifyConn' })`, once for each construction which succeeds. `w-serv-webdata` prints a notice of its own when `getUserIdByToken` is not given.

These options control all of them:
* `logDetail: true` restores the detail: `console.error('[w-serv-hapi] error', detail)`, where `detail` is a copy of the error with credentials masked as `***` (URL credentials `scheme://user:password@host`, `password=...`, `token=...`, `Authorization: ...`, `Bearer ...`). `w-serv-hapi` holds no secret value (the token returned by `getToken` is remembered by `w-serv-webdata`), so a bare password or token string without such a form is not recognized and error texts, user ids and the like then show up: use it for debugging, not for production logs.
* `funLog(label, safe, detail)` takes over: when given, the output goes only to it (the labels and `safe` as above, `detail` as masked above, not given for the notice) and nothing is written to the console. Its throw and the rejection of the promise it returns are swallowed.
* `debug: true` (server and frontend, off by default) reports every option which has the wrong type and is replaced by its default, once for each option in a process, for example `[w-serv-hapi WServHapiServer] invalid opt.genTag: must be a function, using default the built-in random tag generator`. It never contains the value you gave. It goes to `funLog` when a valid one is given, otherwise to `console.warn`. `w-serv-webdata` (and `w-conver-hapi` on the server) receives `debug` too and reports the options it reads. Unknown option names are not reported.

Other output:
* When an `error` listener is attached and does not throw, the event is dispatched as before and neither the console nor `funLog` is used. The value handed to your `error` listener is not changed by `w-serv-hapi` (it is the value of the layer below), with three exceptions: the value thrown or rejected by your `getToken` while the frontend waits for a token (`useWaitToken: true`) is masked before it is emitted (a value without credentials is passed as is, the same object), as `w-serv-webdata` masks the errors of `getToken` once the data synchronization is built; an error of a route of `opt.apis` is a masked copy made by `w-serv-gate`; and when `verifyConn` throws, rejects or is not finished in time for a route of `opt.apis`, the value is a message string (`verifyConn error for apiType[apis]: ...`), of the same form as for the communication routes.
* The other console lines (`Server running at: ...`, the number of clients, `waiting token...`, `get token`) are not error output: they are fixed text, the port, the server address and a number of clients, with no value from outside, controlled by `useShowLog` and not by `logDetail` / `funLog`.
* Output which `w-serv-broadcast` and `w-sync-webdata` print by themselves is not covered.

## Installation

### Using npm(ES6 module):
```alias
npm i w-serv-hapi
```

#### Example for w-serv-hapi-server:
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-serv-hapi/blob/master/srv.mjs)]
```alias
import fs from 'fs'
import _ from 'lodash-es'
// import WOrm from 'w-orm-mongodb/src/WOrmMongodb.mjs' //自行選擇引用ORM
import WOrm from 'w-orm-lowdb/src/WOrmLowdb.mjs' //自行選擇引用ORM
import WServHapiServer from './src/WServHapiServer.mjs'

async function run() {

    //預先刪除w-orm-lowdb資料庫
    try {
        fs.unlinkSync('./db.json')
    }
    catch (err) {}

    //optWOrm
    let optWOrm = {
        // url: 'mongodb://username:password@127.0.0.1:27017',
        // db: 'servhapi',
        url: './db.json',
        db: 'servhapi',
        cl: '',
    }

    //tableNamesExec, tableNamesSync
    let tableNamesExec = ['tabA', 'tabB']
    let tableNamesSync = ['tabA']

    //kpOrm
    let kpOrm = {}
    for (let k in tableNamesExec) {
        let v = tableNamesExec[k]
        let opt = { ...optWOrm, cl: v }
        let wo = new WOrm(opt)
        kpOrm[v] = wo
    }

    async function saveData(cl, r) {

        //w
        let w = kpOrm[cl] //一定要由woItems操作, 否則傳woItems進去WServHapiServer會無法收到change事件

        //save
        await w.save(r) //autoInsert: false
            .then(function(msg) {
                console.log('save then', cl, msg)
            })
            .catch(function(msg) {
                console.log('save catch', cl, msg)
            })

    }

    let r
    r = [
        {
            id: 'id-tabA-peter',
            name: 'peter',
            value: 123,
        },
        {
            id: 'id-tabA-rosemary',
            name: 'rosemary',
            value: 123.456,
        },
        {
            id: 'id-tabA-kettle',
            name: 'kettle',
            value: 456,
        },
    ]
    await saveData('tabA', r)
    r = [
        {
            id: 'id-tabB-peter',
            name: 'peter',
            value: 123,
        },
        {
            id: 'id-tabB-rosemary',
            name: 'rosemary',
            value: 123.456,
        },
    ]
    await saveData('tabB', r)

    let ntv = 0
    let genValue = () => {
        ntv++
        return `value-${ntv}`
    }

    let n = 0
    let tn = setInterval(() => {
        n++
        console.log('update tabA', n)
        r = {
            id: 'id-tabA-peter',
            name: 'peter',
            value: genValue(),
        }
        saveData('tabA', r)
        if (n >= 5) {
            clearInterval(tn)
        }
    }, 3000)

    let procCommon = async (userId, tableName, methodName, input) => {
        // console.log('procCommon call', tableName, methodName, input)
        let r = await kpOrm[tableName][methodName](input)
        // console.log('procCommon result', r)
        return r
    }

    let uploadFile = async (userId, { name, u8a }) => {
        console.log('uploadFile', userId, name, _.size(u8a))
        // fs.writeFileSync(name, Buffer.from(u8a))
        console.log('uploadFile writeFileSync finish')
        return 'finish'
    }

    let add = async (userId, { pa, pb }) => {
        // console.log('add', userId, pa, pb)
        return `result: pa+pb=${pa + pb}`
    }

    let ntg = 0
    let genTag = () => {
        ntg++
        return `tag-${ntg}`
    }

    //WServHapiServer
    let wsrv = new WServHapiServer({
        port: 8080,
        apis: [ //額外之hapi路由, 每條須以gate寫明由誰驗證
            {
                method: 'GET',
                path: '/health',
                gate: 'public', //本套件不驗證
                handler: () => ({ status: 'ok' }),
            },
            {
                method: 'GET',
                path: '/version',
                gate: 'login', //須先通過verifyConn
                handler: () => ({ version: '1.0.0' }),
            },
        ],
        verifyConn: ({ apiType, authorization, headers, query }) => {
            console.log('verifyConn', `apiType[${apiType}]`, `authorization[${authorization}]`)
            return true
        },
        getUserIdByToken: async (token) => { //可使用async或sync函數
            return 'id-for-admin'
        },
        useDbOrm: true, //開啟資料通道, 此時operOrm、tableNamesExec、authorizeExec為必填
        kpOrm,
        operOrm: procCommon, //procCommon的輸入為: userId, tableName, methodName, input
        authorizeExec: async ({ userId, tableName, methodName, input }) => { //可使用async或sync函數, 預設拒絕, 回傳嚴格等於true才放行
            if (userId !== 'id-for-admin') {
                return false //取不到使用者時userId為空字串, 一律拒絕
            }
            if (tableName === 'tabB' && methodName !== 'select') {
                return false //tabB僅供讀取
            }
            return true
        },
        tableNamesExec,
        methodsExec: ['select', 'insert', 'save', 'del'],
        tableNamesSync,
        kpFunExt: { //接收參數第1個為userId, 之後才是前端給予參數
            uploadFile,
            add,
            //...
        },
        // fpTableTags: 'tableTags-serv-hapi.json',
        genTag,
    })

    wsrv.on('error', (err) => {
        console.log(err)
    })

    //停止: 宜先停止前端(其clearBroadcast與clearSync), 再停止伺服器; stop恆resolve, 停止為終態
    // await wsrv.stop()

}
run()

// save then tabA [
//   { n: 1, nInserted: 1, ok: 1 },
//   { n: 1, nInserted: 1, ok: 1 },
//   { n: 1, nInserted: 1, ok: 1 }
// ]
// save then tabB [ { n: 1, nInserted: 1, ok: 1 }, { n: 1, nInserted: 1, ok: 1 } ]
// Server running at: http://DESKTOP-6R7USAO:8080
// Server[port:8080]: now clients: 1
// uploadFile id-for-admin zdata.b1 3
// uploadFile writeFileSync finish
// update tabA 1
// save then tabA [ { n: 1, nModified: 1, ok: 1 } ]
// update tabA 2
// save then tabA [ { n: 1, nModified: 1, ok: 1 } ]
// update tabA 3
// save then tabA [ { n: 1, nModified: 1, ok: 1 } ]
// update tabA 4
// save then tabA [ { n: 1, nModified: 1, ok: 1 } ]
// update tabA 5
// save then tabA [ { n: 1, nModified: 1, ok: 1 } ]
```

#### Example for w-serv-hapi-client:
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-serv-hapi/blob/master/scl.mjs)]
```alias
// import fs from 'fs'
import WServHapiClient from './src/WServHapiClient.mjs'

async function client() {

    //WServHapiClient
    let instWServHapiClient = new WServHapiClient({
        url: 'http://localhost:8080',
        useWaitToken: false,
        getToken: () => {
            return 'token-for-test' //Vue.prototype.$store.state.userToken
        },
        getServerMethods: (r) => {
            console.log('getServerMethods', r)
            //Vue.prototype.$fapi = r

            //select tabA
            r.tabA.select(({ prog, p, m }) => {
                console.log('select tabA', prog, p, m)
            })
                .then((res) => {
                    console.log('r.tabA.select then', res)
                })
                .catch((err) => {
                    console.log('r.tabA.select catch', err)
                })

            //select tabB
            r.tabB.select(({ prog, p, m }) => {
                console.log('select tabB', prog, p, m)
            })
                .then((res) => {
                    console.log('r.tabB.select then', res)
                })
                .catch((err) => {
                    console.log('r.tabB.select catch', err)
                })

            //uploadFile
            r.uploadFile({
                name: 'zdata.b1',
                u8a: new Uint8Array([66, 97, 115]),
            }, ({ prog, p, m }) => {
                console.log('uploadFile', prog, p, m)
            })

            //add
            r.add({
                pa: 1,
                pb: 2.5,
            }, ({ prog, p, m }) => {
                console.log('add', prog, p, m)
            })
                .then((res) => {
                    console.log('add then', res)
                })
                .catch((err) => {
                    console.log('add catch', err)
                })

        },
        recvData: (r) => {
            console.log('recvData', r)
            //Vue.prototype.$store.commit(Vue.prototype.$store.types.UpdateTableData, r)
        },
        getRefreshState: (r) => {
            console.log('getRefreshState', 'needToRefresh', r.needToRefresh)
        },
        getRefreshTable: (r) => {
            console.log('getRefreshTable', 'tableName', r.tableName, 'timeTag', r.timeTag)
        },
        getBeforeUpdateTableTags: (r) => {
            console.log('getBeforeUpdateTableTags', 'needToRefresh', JSON.stringify(r.oldTableTags) !== JSON.stringify(r.newTableTags))
        },
        getAfterUpdateTableTags: (r) => {
            console.log('getAfterUpdateTableTags', 'needToRefresh', JSON.stringify(r.oldTableTags) !== JSON.stringify(r.newTableTags))
        },
    })

    instWServHapiClient.on('error', (err) => {
        console.log(err)
    })

    //停止(例如登出時): clearBroadcast與clearSync兩者皆須呼叫, 之後再停止伺服器
    // instWServHapiClient.clearBroadcast()
    // instWServHapiClient.clearSync()

}
client()

// getServerMethods {
//   tabA: {
//     select: [AsyncFunction: f],
//     insert: [AsyncFunction: f],
//     save: [AsyncFunction: f],
//     del: [AsyncFunction: f]
//   },
//   tabB: {
//     select: [AsyncFunction: f],
//     insert: [AsyncFunction: f],
//     save: [AsyncFunction: f],
//     del: [AsyncFunction: f]
//   },
//   uploadFile: [AsyncFunction: f],
//   add: [AsyncFunction: f]
// }
// select tabA 100 98 upload
// select tabB 100 98 upload
// add 100 107 upload
// getBeforeUpdateTableTags needToRefresh true
// getRefreshState needToRefresh true
// getRefreshTable tableName tabA timeTag tag-1
// select tabA 100 246 download
// r.tabA.select then [
//   { id: 'id-tabA-peter', name: 'peter', value: 123 },
//   { id: 'id-tabA-rosemary', name: 'rosemary', value: 123.456 },
//   { id: 'id-tabA-kettle', name: 'kettle', value: 456 }
// ]
// add 100 93 download
// add then result: pa+pb=3.5
// recvData {
//   tableName: 'tabA',
//   timeTag: 'tag-1',
//   data: [
//     { id: 'id-tabA-peter', name: 'peter', value: 123 },
//     { id: 'id-tabA-rosemary', name: 'rosemary', value: 123.456 },
//     { id: 'id-tabA-kettle', name: 'kettle', value: 456 }
//   ]
// }
// getAfterUpdateTableTags needToRefresh false
// select tabB 100 194 download
// r.tabB.select then [
//   { id: 'id-tabB-peter', name: 'peter', value: 123 },
//   { id: 'id-tabB-rosemary', name: 'rosemary', value: 123.456 }
// ]
// getBeforeUpdateTableTags needToRefresh true
// getRefreshState needToRefresh true
// getRefreshTable tableName tabA timeTag tag-2
// recvData {
//   tableName: 'tabA',
//   timeTag: 'tag-2',
//   data: [
//     { id: 'id-tabA-peter', name: 'peter', value: 'value-1' },
//     { id: 'id-tabA-rosemary', name: 'rosemary', value: 123.456 },
//     { id: 'id-tabA-kettle', name: 'kettle', value: 456 }
//   ]
// }
// getAfterUpdateTableTags needToRefresh false
// getBeforeUpdateTableTags needToRefresh true
// getRefreshState needToRefresh true
// getRefreshTable tableName tabA timeTag tag-3
// recvData {
//   tableName: 'tabA',
//   timeTag: 'tag-3',
//   data: [
//     { id: 'id-tabA-peter', name: 'peter', value: 'value-2' },
//     { id: 'id-tabA-rosemary', name: 'rosemary', value: 123.456 },
//     { id: 'id-tabA-kettle', name: 'kettle', value: 456 }
//   ]
// }
// getAfterUpdateTableTags needToRefresh false
// getBeforeUpdateTableTags needToRefresh true
// getRefreshState needToRefresh true
// getRefreshTable tableName tabA timeTag tag-4
// recvData {
//   tableName: 'tabA',
//   timeTag: 'tag-4',
//   data: [
//     { id: 'id-tabA-peter', name: 'peter', value: 'value-3' },
//     { id: 'id-tabA-rosemary', name: 'rosemary', value: 123.456 },
//     { id: 'id-tabA-kettle', name: 'kettle', value: 456 }
//   ]
// }
// getAfterUpdateTableTags needToRefresh false
// getBeforeUpdateTableTags needToRefresh true
// getRefreshState needToRefresh true
// getRefreshTable tableName tabA timeTag tag-5
// recvData {
//   tableName: 'tabA',
//   timeTag: 'tag-5',
//   data: [
//     { id: 'id-tabA-peter', name: 'peter', value: 'value-4' },
//     { id: 'id-tabA-rosemary', name: 'rosemary', value: 123.456 },
//     { id: 'id-tabA-kettle', name: 'kettle', value: 456 }
//   ]
// }
// getAfterUpdateTableTags needToRefresh false
// getBeforeUpdateTableTags needToRefresh true
// getRefreshState needToRefresh true
// getRefreshTable tableName tabA timeTag tag-6
// recvData {
//   tableName: 'tabA',
//   timeTag: 'tag-6',
//   data: [
//     { id: 'id-tabA-peter', name: 'peter', value: 'value-5' },
//     { id: 'id-tabA-rosemary', name: 'rosemary', value: 123.456 },
//     { id: 'id-tabA-kettle', name: 'kettle', value: 456 }
//   ]
// }
// getAfterUpdateTableTags needToRefresh false
```

### In a browser(UMD module):

Add script for w-serv-hapi-client.
```alias
<script src="https://yuda-lyu.github.io/w-serv-hapi/dist/w-serv-hapi-client.umd.js"></script>
```

#### Example for w-serv-hapi-client:
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-serv-hapi/blob/master/web.html)]
```alias
let $fapi = null

async function client() {

    //WServHapiClient
    let WServHapiClient = window['w-serv-hapi-client']
    let wshc = new WServHapiClient({
        url: 'http://localhost:8080',
        useWaitToken: false,
        getToken: () => {
            return '' //Vue.prototype.$store.state.userToken
        },
        getServerMethods: (r) => {
            console.log('getServerMethods', r)

            //save
            //Vue.prototype.$fapi = r
            $fapi = r

            //select tabA
            r.tabA.select(({ prog, p, m }) => {
                console.log('select tabA', prog, p, m)
            })
                .then((res) => {
                    console.log('r.tabA.select then', res)
                })
                .catch((err) => {
                    console.log('r.tabA.select catch', err)
                })

            //select tabB
            r.tabB.select(({ prog, p, m }) => {
                console.log('select tabB', prog, p, m)
            })
                .then((res) => {
                    console.log('r.tabB.select then', res)
                })
                .catch((err) => {
                    console.log('r.tabB.select catch', err)
                })

            //uploadFile
            r.uploadFile({
                name: 'zdata.b1',
                u8a: new Uint8Array([66, 97, 115]),
            // u8a: new Uint8Array(fs.readFileSync('../_data/500mb.7z')), //最多500mb, 因測試使用w-conver-hapi, 其依賴新版@hapi/pez無法處理1g檔案, 會出現: Invalid string length
            }, ({ prog, p, m }) => {
                console.log('uploadFile', prog, p, m)
            })

            //add
            r.add({
                pa: 1,
                pb: 2.5,
            }, ({ prog, p, m }) => {
                console.log('add', prog, p, m)
            })
                .then((res) => {
                    console.log('add then', res)
                })
                .catch((err) => {
                    console.log('add catch', err)
                })

        },
        recvData: (r) => {
            console.log('recvData', r)
            //Vue.prototype.$store.commit(Vue.prototype.$store.types.UpdateTableData, r)
        },
        getRefreshState: (r) => {
            console.log('getRefreshState', 'needToRefresh', r.needToRefresh)
        },
        getRefreshTable: (r) => {
            console.log('getRefreshTable', 'tableName', r.tableName, 'timeTag', r.timeTag)
        },
        getBeforeUpdateTableTags: (r) => {
            console.log('getBeforeUpdateTableTags', 'needToRefresh', JSON.stringify(r.oldTableTags) !== JSON.stringify(r.newTableTags))
        },
        getAfterUpdateTableTags: (r) => {
            console.log('getAfterUpdateTableTags', 'needToRefresh', JSON.stringify(r.oldTableTags) !== JSON.stringify(r.newTableTags))
        },
    })

    return wshc
}
client()
    .catch((err) => {
        console.log(err)
    })

// getServerMethods {
//   tabA: {
//     select: [AsyncFunction: f],
//     insert: [AsyncFunction: f],
//     save: [AsyncFunction: f],
//     del: [AsyncFunction: f]
//   },
//   tabB: {
//     select: [AsyncFunction: f],
//     insert: [AsyncFunction: f],
//     save: [AsyncFunction: f],
//     del: [AsyncFunction: f]
//   },
//   uploadFile: [AsyncFunction: f],
//   add: [AsyncFunction: f]
// }
// select tabA 100 98 upload
// select tabB 100 98 upload
// add 100 107 upload
// getBeforeUpdateTableTags needToRefresh true
// getRefreshState needToRefresh true
// getRefreshTable tableName tabA timeTag tag-1
// select tabA 100 246 download
// r.tabA.select then [
//   { id: 'id-tabA-peter', name: 'peter', value: 123 },
//   { id: 'id-tabA-rosemary', name: 'rosemary', value: 123.456 },
//   { id: 'id-tabA-kettle', name: 'kettle', value: 456 }
// ]
// add 100 93 download
// add then result: pa+pb=3.5
// recvData {
//   tableName: 'tabA',
//   timeTag: 'tag-1',
//   data: [
//     { id: 'id-tabA-peter', name: 'peter', value: 123 },
//     { id: 'id-tabA-rosemary', name: 'rosemary', value: 123.456 },
//     { id: 'id-tabA-kettle', name: 'kettle', value: 456 }
//   ]
// }
// getAfterUpdateTableTags needToRefresh false
// select tabB 100 194 download
// r.tabB.select then [
//   { id: 'id-tabB-peter', name: 'peter', value: 123 },
//   { id: 'id-tabB-rosemary', name: 'rosemary', value: 123.456 }
// ]
// getBeforeUpdateTableTags needToRefresh true
// getRefreshState needToRefresh true
// getRefreshTable tableName tabA timeTag tag-2
// recvData {
//   tableName: 'tabA',
//   timeTag: 'tag-2',
//   data: [
//     { id: 'id-tabA-peter', name: 'peter', value: 'value-1' },
//     { id: 'id-tabA-rosemary', name: 'rosemary', value: 123.456 },
//     { id: 'id-tabA-kettle', name: 'kettle', value: 456 }
//   ]
// }
// getAfterUpdateTableTags needToRefresh false
// getBeforeUpdateTableTags needToRefresh true
// getRefreshState needToRefresh true
// getRefreshTable tableName tabA timeTag tag-3
// recvData {
//   tableName: 'tabA',
//   timeTag: 'tag-3',
//   data: [
//     { id: 'id-tabA-peter', name: 'peter', value: 'value-2' },
//     { id: 'id-tabA-rosemary', name: 'rosemary', value: 123.456 },
//     { id: 'id-tabA-kettle', name: 'kettle', value: 456 }
//   ]
// }
// getAfterUpdateTableTags needToRefresh false
// getBeforeUpdateTableTags needToRefresh true
// getRefreshState needToRefresh true
// getRefreshTable tableName tabA timeTag tag-4
// recvData {
//   tableName: 'tabA',
//   timeTag: 'tag-4',
//   data: [
//     { id: 'id-tabA-peter', name: 'peter', value: 'value-3' },
//     { id: 'id-tabA-rosemary', name: 'rosemary', value: 123.456 },
//     { id: 'id-tabA-kettle', name: 'kettle', value: 456 }
//   ]
// }
// getAfterUpdateTableTags needToRefresh false
// getBeforeUpdateTableTags needToRefresh true
// getRefreshState needToRefresh true
// getRefreshTable tableName tabA timeTag tag-5
// recvData {
//   tableName: 'tabA',
//   timeTag: 'tag-5',
//   data: [
//     { id: 'id-tabA-peter', name: 'peter', value: 'value-4' },
//     { id: 'id-tabA-rosemary', name: 'rosemary', value: 123.456 },
//     { id: 'id-tabA-kettle', name: 'kettle', value: 456 }
//   ]
// }
// getAfterUpdateTableTags needToRefresh false
// getBeforeUpdateTableTags needToRefresh true
// getRefreshState needToRefresh true
// getRefreshTable tableName tabA timeTag tag-6
// recvData {
//   tableName: 'tabA',
//   timeTag: 'tag-6',
//   data: [
//     { id: 'id-tabA-peter', name: 'peter', value: 'value-5' },
//     { id: 'id-tabA-rosemary', name: 'rosemary', value: 123.456 },
//     { id: 'id-tabA-kettle', name: 'kettle', value: 456 }
//   ]
// }
// getAfterUpdateTableTags needToRefresh false
```

## 用法
伺服端與前端寫於同一支ES module,以Node.js執行;資料庫用 `w-orm-lowdb`(須另行安裝),占用本機8080埠,並於工作目錄寫出 `db.json`、`tableTags.json` 與 `uploadTemp` 資料夾.瀏覽器頁面由其他來源載入時,伺服端另須以 `corsOrigins` 放行(預設僅 `http://localhost`).

```alias
import WOrm from 'w-orm-lowdb/src/WOrmLowdb.mjs'
import WServHapiServer from 'w-serv-hapi/src/WServHapiServer.mjs'
import WServHapiClient from 'w-serv-hapi/src/WServHapiClient.mjs'

//資料表之ORM實例
let tabA = new WOrm({ url: './db.json', db: 'demo', cl: 'tabA' })
await tabA.save([{ id: 'id-1', name: 'peter' }])

//伺服端
let kpOrm = { tabA }
let srv = new WServHapiServer({
    port: 8080,
    useInert: false,
    useShowLog: false,
    verifyConn: ({ authorization }) => authorization === 'Bearer token-1', //驗證連線之token, 未給時全部放行並於啟動時提示
    apis: [{ method: 'GET', path: '/health', gate: 'public', handler: () => ({ status: 'ok' }) }], //額外之路由, 每條須有gate
    useDbOrm: true, //開啟資料通道
    kpOrm,
    operOrm: (userId, tableName, methodName, input) => kpOrm[tableName][methodName](input),
    authorizeExec: ({ userId, methodName }) => userId === 'user-1' && methodName === 'select', //預設拒絕
    tableNamesExec: ['tabA'],
    tableNamesSync: ['tabA'],
    getUserIdByToken: (token) => (token === 'token-1' ? 'user-1' : ''), //須完整驗證token
    kpFunExt: { add: (userId, { a, b }) => a + b }, //不經authorizeExec, 須自行把關
    sysFuncsPublic: ['[sys:getFuncList]'], //無身分者取不到同步表時間戳與廣播
})
await srv.ready()

//前端(Node.js或瀏覽器)
let cli = new WServHapiClient({
    url: 'http://localhost:8080',
    getToken: () => 'token-1',
    getServerMethods: async (fapi) => {
        console.log('add', await fapi.add({ a: 1, b: 2 }))
        console.log('select', await fapi.tabA.select())

        //停止: 先停前端(clearBroadcast與clearSync), 再停伺服端
        cli.clearBroadcast()
        cli.clearSync()
        await srv.stop()

    },
})

// => add 3
// => select [ { id: 'id-1', name: 'peter' } ]
```

## Breaking changes

### Paths fixed at construction, `host`, `{ check }`, the error of a failed stop (after 1.1.97)
Requires `w-serv-gate ^1.0.9`, `w-conver-hapi ^2.1.94` and `wsemi ^1.9.138`.

* **Relative paths are resolved once, at construction**: `pathStaticFiles`, and the relative paths in `handler: { directory }`, `handler: { file }` and `h.file` of the routes of `opt.apis`. They used to be resolved for every request, so changing the working directory (`process.chdir`) changed which files were served. If you rely on it, give an absolute path, or construct the server after the working directory is set.
* **More values of `pathStaticFiles` throw at construction**: a string which has only white space, which has a part of only white space between its separators, or which has a NUL character. The message starts with `invalid opt.pathStaticFiles: must`. Give the path of a folder.
* **The `error` event of a failed stop keeps the `code` and the other properties of the original error**, and a merge which is not finished in time is reported in the same way. It used to be a new `Error` with only the message. Values in it which look like credentials are masked.
* **The message about a wrong `gate` names the new form**: `must be 'public', 'login', { can: a non-empty string } or { check: a function }`. Change the code which compares the whole message.
* **`maxNodes` also applies to the control requests of an upload** (the check, the merge and the query of the merge): a packet with more elements is refused as an invalid one. The list of the slices of a file counts 3 elements for each slice, so the default 5000000 is enough for about 1.6 million slices. When you give a small `maxNodes`, make sure that it covers the largest file.

New, nothing to change: `opt.host` (see *Address of the service*), `opt.maxConns` and `gate: { check: fn }` (see *Routes in `opt.apis`*). The communication routes now answer 503 when `maxConns` (default 10000) requests are being handled at the same time, and the frontend tries again as usual; the routes of `opt.apis` and the static files are not counted.

The rest is in 〈Breaking changes〉 of the READMEs of `w-conver-hapi` (after 2.1.93) and `w-serv-gate` (after 1.0.8). What `w-conver-hapi` changes for the server which it creates by itself (its default address) does not apply here.

### Options whose reading throws (after 1.1.96)
* **`opt.apis` whose reading throws** (an accessor or a `Proxy` which throws) throws `invalid opt.apis: must be a readable value` at construction, the same as for a key inside a route. A value which can be read but is not an array still means no additional route.
* **`opt.corsOrigins` whose content can not be read** throws `invalid opt.corsOrigins: must be a readable array` at construction. The text of your own error is not included.

### Token returned as an object which can be awaited (after 1.1.95)
Requires `w-serv-webdata ^1.1.109`.

* **An object which `getToken` returns and which can be awaited is waited for, also when it is not a promise.** Its result is sent as the token with the data and with every polling. It used to be taken as "no token" there, so it had to be wrapped by an `async` function or by `Promise.resolve()`; the wrapper still works.

### Static files and `pathUploadTemp`, stopping, types and time limit of the token (after 1.1.94)
Requires `w-serv-webdata ^1.1.108`, `w-conver-hapi ^2.1.92`, `w-serv-gate ^1.0.7` and `wsemi ^1.9.132`.

Server:
* **`pathUploadTemp` is not served as static files**: when `pathStaticFiles` contains it or is the same folder, the static route (`useInert: true`) answers every address inside it, and the address of the folder itself, with the same 404 as for a file which does not exist. If a page loads uploaded files from there, give them with the `download` event, or copy them to another folder of `pathStaticFiles`.
* **A static file behind a link whose real location can not be read is answered as not existing**, for example while another program is using it. As soon as it can be read it is served as usual. Files which are not behind a link are not affected.
* **`stop` waits for the merges of uploaded files**: its promise is fulfilled after the merges in progress have finished, within about 5 seconds in total, and one `error` event is emitted when a merge is not finished in time. The `error` event of a failed stop is an `Error` with the message of the original one.
* **Routes of `opt.apis` with `handler: { directory }` or `handler: { file }` can be used with `useInert: false`**: the server used to fail to start. You do not have to register `@hapi/inert` by yourself; if you do, do it right after the construction.
* **An element of `opt.corsOrigins` which is not a string throws `invalid opt.corsOrigins[<i>]: must be a string`**, also for an empty slot of the array (it used to be ignored); the others used to throw a `TypeError` of JavaScript. An empty slot in `opt.apis` throws `route: invalid defs[<i>]: must be a plain object` (it used to throw a `TypeError` of JavaScript). Remove such elements.
* **A `pre` or `ext` item of a route in `opt.apis` which is not a plain object** (for example an instance of a class) is handled like a plain one when its function throws or rejects: 500 `handlerError` and one `error` event. It used to be left to hapi, which did not always answer with a failure. To continue after a failure of `pre`, let its `failAction` return the value for `req.pre`.

Frontend:
* **`tokenTimeoutMs` also limits the `getToken` which is called for the header of a request**: the attempt fails with `getToken timeout`, emits one `error` event and is retried. When `getToken` needs more than 10 seconds, increase `tokenTimeoutMs`. The notice of a wrong value (with `opt.debug: true`) now starts with `[w-serv-hapi WServHapiClient]`.
* **`useWaitToken: true` accepts a finite number as a token** and waits for every object which can be awaited, not only for a promise; both used to be taken as "no token yet". If you return `0` for "no token", return an empty string instead.
* **An invalid `url` throws at construction** (see *Address of the service*). A value which is not a string and the empty string used to mean the default address; remove the key instead. A username or a password in the address is refused too: give the identity by `getToken`.
* **A token which an HTTP header can not carry is refused** (see *Identity verification*): remove line breaks, or encode the token and decode it in `verifyConn`.

Server and frontend:
* **At most 1000 arguments for a call**: change `fapi.ext(...rows)` to `fapi.ext(rows)`, and let the function on the server take an array.
* **Every typed array, `DataView` and `Buffer` arrives as the same type**, also inside objects and arrays; most of them used to arrive as ordinary objects. Remove the code which converts them back, and update the server and the frontend together: a side of a previous version can not read these types.

The rest is in 〈Breaking changes〉 of the READMEs of `w-conver-hapi` (after 2.1.89) and `w-serv-webdata` (after 1.1.106).

### Routes of `opt.apis` declare who verifies them, stricter options, time limits (after 1.1.92)
Requires `w-serv-webdata ^1.1.105`, `w-conver-hapi ^2.1.88`, `w-serv-gate ^1.0.3` and `wsemi ^1.9.128`.

Routes of `opt.apis`:
* **Every route must have `gate`**; without it the constructor throws. Write `gate: 'public'` for a route whose handler verifies by itself (it means "not verified by `w-serv-hapi`"), and `gate: 'login'` for a route which `verifyConn` should protect. List the routes to change with `apis.filter((r) => !['public', 'login'].includes(r.gate)).map((r) => [r.method, r.path])`. Add the key in the same change as the upgrade: earlier versions hand the routes to hapi, which refuses this key.
* **Some hapi settings can not be used**: `options` as a function, `config`, `options.handler`, `options.ext.onPreAuth`, `options.ext.onPreResponse`, `options.cors.origin` and others (the full list is in the README of `w-serv-gate`, section 〈路由之宣告〉). Give `options` as an object, use `opt.corsOrigins` for cross-origin access, and move an `onPreAuth` check into the handler or into `verifyConn` with `gate: 'login'`.
* **The body of a failure reply is now `{ err, code }`**, listed in *Routes in `opt.apis`*. It was the body of hapi `{ statusCode, error, message }`. Code which reads `statusCode`, `error` or `message` must read the HTTP status, `err` or `code` instead. The message of a 4xx Boom is no longer sent, and of its headers only `retry-after`, `allow` and `connection: close` are kept: reply with `h.response(...).code(n)` to send your own text or headers.
* **Some status codes change**: a 5xx Boom other than 503 (including 501, 502 and 504) becomes 500; use `h.response(...).code(502)` to keep it. A repeated `Host` header, or a `Host` different from the host of the request target, gets 403. A route which takes the body as a stream (`options.payload.output: 'stream'`) answers 411 to a request without `content-length` and 415 to a compressed body: send `content-length` and do not compress. `h.abandon` and `h.close` are not supported: use `h.response(<stream>)`.
* **`onPreResponse` extensions**: one registered after `ready` is no longer called for the failure replies of these routes; one registered right after the construction still receives the Boom, and when it replaces the Boom no `error` event is emitted. Build the reply in the handler instead of rewriting it there.
* **A handler which throws (or any other 5xx failure) now emits one `error` event** with a masked copy of the error, and hapi no longer prints the stack to the console by itself. Attach an `error` listener, or set `logDetail: true` or `funLog`, to get the detail.

Verification:
* **`verifyConn` which is given but is not a function throws at construction** (`invalid opt.verifyConn: must be a function`); the server used to start and to deny every request of the communication routes. An `async function*` is not accepted either. Give a function, or remove the key.
* **A notice is printed when `verifyConn` is not given**; requests are still accepted. Give `verifyConn: () => true` when the service is public on purpose.
* **The checks have a time limit**: `verifyConn`, `getUserIdByToken` and `authorizeExec` are refused when their promise is not settled within `checkTimeoutMs` (default 10000 milliseconds). Increase it when a check needs more time.

Options:
* **`opt` must be a plain object** (server and frontend): an instance of a class, an array, a string or a function throws `invalid opt: must be a readable object`. Give an object literal and list every key you use; a method of a class instance must be wrapped in an arrow function.
* **Every option is read once, at construction.** Changing `opt` afterwards has no effect. This includes the routes of `opt.apis`: a route added to the array, or a `gate` or `options` changed, after the construction is not used (before, routes added before the server started were registered). Add a route later with `getServer()`.
* **The error messages are rewritten**: `invalid opt.<key>` becomes `invalid opt.<key>: must be ...` (for example `invalid opt.useInert: must be a boolean`), and `invalid opt.getToken when opt.useWaitToken=true` becomes `invalid opt.getToken: must be given when opt.useWaitToken is true`. Change the code which compares the whole message.
* **The old name `fnTableTags` is removed**: giving it throws `invalid opt.fnTableTags: removed, use opt.fpTableTags`. Rename the key.
* **`port` accepts an integer or a decimal string**: `'0x10'` and the like used to be converted, now the default 8080 is used.
* **`logDetail`, `funLog`, `genTag` and the four callbacks `getRefreshState`, `getRefreshTable`, `getBeforeUpdateTableTags`, `getAfterUpdateTableTags` no longer throw when their type is wrong**: the default is used, as `onTrace`, `useShowLog` and `useWaitToken` already did. If you relied on the throw to find a wrong value, set `opt.debug: true`, which prints for example `[w-serv-hapi WServHapiServer] invalid opt.genTag: must be a function, using default the built-in random tag generator` and `[w-serv-hapi WServHapiClient] invalid opt.getRefreshState: must be a function, using default none`; nothing is printed without it. An `async function*` given to `getToken`, `getServerMethods` or `recvData` throws at construction.
* **`logDetail` and `funLog` also apply to the diagnostic output of `w-conver-hapi`** (server and frontend; on the frontend this includes the messages about retries). A `funLog` which selects by label receives new labels.

Requests which match no route:
* **A request which has a body is answered before the body is received**, with the same 404 as before (400 when the path can not be decoded), and the connection is closed. In an `onPreResponse` extension this 404 is a normal response and not a Boom, and so is the 413 of the communication routes: check the status code instead of `isBoom`. An `onRequest` extension which rewrites the URL must be registered right after the construction (through `getServer`), not after `ready`.
* An `OPTIONS` request which has a body is not a preflight request and gets 404. A request target without a path gets 400.

From `w-serv-webdata` (the section 〈Breaking changes〉 of its README is the full text):
* **The frontend `getToken` has a time limit** (`tokenTimeoutMs`, default 10000 milliseconds; there was none, see *Identity verification*). When its promise needs more time, for example because it waits for the user to log in, increase the value, or give `useWaitToken: true`.
* **The frontend requests again by itself what it did not get**: the function list, the timestamps and the data of the synchronized tables are requested again when the server did not reply (first at the next successful polling, then at growing intervals of at most 32 pollings, about 64 seconds), and the function list and the timestamps also after the server was restarted or the frontend was offline for long. Before, a frontend whose first request failed had to be reloaded, and a table was updated only at its next change. The server therefore gets more calls of `[sys:getFuncList]`, `[sys:getTableTags]` and `select`, and a frontend which is not allowed to call `[sys:getTableTags]` gets one more `permission denied` each time. Change the code which counts calls or `error` events; code which creates a new frontend after the first failure can wait instead.
* **The object given to `getServerMethods` can get more functions later** (see *Adding tables at run time*), with the new event `addServerMethods`: keep the object itself, not a copy. A new function whose name is already used by a member you added to that object is skipped, with one `error` event `{ msg: 'can not bind server method', err, name }`.
* The broadcasts whose `mode` is `syncFuncs` or `syncKpTable` are reserved: use another `mode` when you call `broadcast` by yourself. The input of a polling has one more key `mark`, and `data` of `clientEnter`, `clientLeave` and `getClients()` is only `{ clientId }`.
* New `error` events are emitted for the failures of your functions (`authorizeExec error`, `operOrm error`, `kpFunExt error`, `genTag error` and others): include them when you count or filter by `msg`.
* At most `maxClients` (default 10000) frontends are online at the same time: increase it when you need more. `clientId` is limited to 1 to 128 characters, and a token to 16384 characters: do not put large data into the token.
* `getUserIdByToken` which returns a value other than a string (except `undefined` and `null`) is refused: return `String(id)`.
* An `Error` thrown by `getUserIdByToken` or `authorizeExec` reaches the frontend as `permission denied`, and one thrown by `operOrm` as `can not execute function`; the original error is in the `error` event. To tell the frontend the reason, reject with a string.
* **More messages are rewritten**: calling a function which does not exist, or a table method which is not in `methodsExec`, gets `can not find function` (it was `invalid func[<name>]`), and a wrong option throws `invalid opt.<key>: must be ...` (for example `invalid opt.kpOrm[tabA]: must be an EventEmitter`, it was `kpOrm[tabA] can not listen to change events`). Change the code and the tests which compare these messages.
* `kpFunExt` must be a plain object: give an object literal instead of an instance of a class.
* A notice is printed when `getUserIdByToken` is not given.
* The rejection of an `async` callback of the frontend is emitted as an `error` event; it used to be an unhandled rejection.
* A polling which is waiting when the server stops gets `[sys:polling] stopped`.
* A frontend which was polling without an identity and then carries a valid token is accepted at its next polling; it used to be refused for about 10 seconds. If you relied on the refusal, set `sysFuncsPublic: ['[sys:getFuncList]']`.

From `w-conver-hapi` 2.1.87 and 2.1.88 (the section 〈Breaking changes〉 of its README is the full text):
* A packet of `execute` with more than `maxNodes` (default 5000000) objects, arrays and items is refused: use typed arrays for large numeric data, split the data, or increase `maxNodes`.
* The size of a body is checked after `verifyConn`: a request which `verifyConn` refuses gets `permission denied` whatever its size is.
* **Every result of `verifyConn` which is not a boolean is waited for**, also an object with a `then` method which is not an ordinary promise; the communication routes used to refuse such a result at once. Only `true` lets the request pass, so check that a library promise gives `true` only for the requests you accept.
* **An upload whose files in `pathUploadTemp` can not be read or written is retried instead of being processed again**: the frontend gets `merge-slices-push failed` or `merge-slices-get failed` and sends the request again, the received slices and the stored results are kept, and the server emits one `error` event for each failed request, whose text ends with `can not read the state of the upload files`. When this event keeps appearing, check the permissions of `pathUploadTemp` and the programs which lock its files. While the files stay unusable `upload` stays pending: give it `opt.signal` when you need a time limit.
* A merged file which is locked for a moment is waited for (about 3 seconds) before the upload fails.
* A stream which your `download` listener gives and which fails to open or to close: the service keeps working. A stream given by a second `pm.resolve` of the same event is not used, and is closed by the service.
* A `HEAD` request of a download whose stream is the HTTP response of another server gets the same status and headers as `GET`, no longer those of that response.
* A promise returned by `cbProgress` (frontend) which is rejected is reported by one `error` event `cbProgress error: <message>`; it used to be an unhandled rejection.
* The diagnostic output has one more label, `upload-controller <step> error`, and `merge slices error` can have an `errCode`.

New options: `checkTimeoutMs`, `maxClients`, `maxNodes`, `maxSizeUpload` (server), `tokenTimeoutMs` (frontend) and `debug` (server and frontend).

### Diagnostic output and masking by `wsemi`
Requires `w-serv-webdata ^1.1.20`, `w-conver-hapi ^2.1.12` and `wsemi ^1.9.33`. Diagnostic output and masking now come from the shared module of `wsemi`; no compatibility with the earlier output is kept. What you may notice:
* **The console output of `w-serv-hapi` when no `error` listener is attached is now a safe summary by default** (server and frontend). It was `console.error('[w-serv-hapi]', value)` with the (credential-masked) value of the event, which could still carry the rejected value of `getUserIdByToken`, the value thrown by `getToken`, user ids and other text you supplied. It is now `console.error('[w-serv-hapi] error', { from, errType, errCode })` without any text (see *Diagnostic output*). Code that reads the error text from this console line (for example log filters matching the message after `[w-serv-hapi]`) must attach an `error` listener, or set `logDetail: true` (masked detail as the second argument) or `funLog` (label, safe, detail). The first argument is now `'[w-serv-hapi] error'` instead of `'[w-serv-hapi]'`; a substring match on `[w-serv-hapi]` still works. `logDetail` and `funLog` therefore now apply to the output of `w-serv-hapi` itself as well, in addition to being forwarded to `w-serv-webdata`.
* **The mask text of the diagnostic output is `***` instead of `[token]`** (`funLog` detail and `logDetail` output of `w-serv-webdata`). Code that matches the literal `[token]` in logs must be changed. Credentials other than tokens (URL credentials, `password=...`, `Authorization`, `Bearer`) are masked as well, and a token shorter than 4 characters is not masked.
* **Error values of the data channel are masked** (`w-serv-webdata`): the `error` events of the server, the rejected values of frontend requests and the `{ state: 'error', msg }` returned to the frontend (for example the rejection of `authorizeExec`, `getUserIdByToken`, a `kpFunExt` function or your ORM) are replaced by a masked copy when they contain credentials or a recently seen token; a value without them is passed as is (same object). Fixed messages such as `permission denied` are never changed.
* **Frontend with `useWaitToken: true`**: the `error` event for a `getToken` that throws or rejects carries a masked copy (same class, the original is unchanged) when the value contains credentials; a value without credentials is the same object as before.
* New option `onTrace` (server and frontend) is forwarded to `w-serv-webdata` and from there to `w-serv-broadcast`. It is not forwarded to `w-conver-hapi`, whose frontend has an option of the same name for retry and polling events.

## Upgrade Notes

### w-serv-webdata ^1.1.16: system functions, `sysFuncsPublic` (compatible default)
`w-serv-hapi` forwards the option `sysFuncsPublic` to `w-serv-webdata` as is; it is neither defaulted nor validated by `w-serv-hapi`.
* **Default is unchanged: all three system functions are public.** When `sysFuncsPublic` is not given (undefined or null), a frontend without a token, and frontends built with components published earlier (whose polling carries no token), still bind, synchronize tables and receive pushes exactly as before.
* **Recommended: set it explicitly** once your frontend uses a component that carries the token (the frontend `getToken` is also called for every polling round and its value is sent in `__sysToken__`). With `sysFuncsPublic: ['[sys:getFuncList]']`, a caller without a valid identity cannot get the table timestamps (`[sys:getTableTags]`) or the broadcasts (`[sys:polling]`), while a caller with a valid token works as usual. A caller without an identity is answered with a fixed `permission denied` message (polling: `[sys:polling] permission denied`), and the reason is reported through the server `error` event (`{ msg: 'permission denied', func }`; polling: `{ msg: '[sys:polling] permission denied', err: 'empty userId' }`). If `getUserIdByToken` throws or rejects, the call is always rejected, even for a function listed in `sysFuncsPublic`: an ordinary call is answered with `permission denied` when an `Error` was thrown or the check was not finished within `checkTimeoutMs`, and with the rejected value itself when it is not an `Error` (for example a string); the original value is reported through the `error` event. Polling is answered with the fixed message `[sys:polling] permission denied` and reported as `{ msg: '[sys:polling] verifyPolling error', err: <the value> }`.
* A deployment whose `getUserIdByToken` always returns an empty string (for example a single sign-on service whose login page is used before logging in) must keep the default, or list exactly the system functions that the not-logged-in frontend needs and that carry nothing sensitive.
* A value that is given but invalid (not an array, or an element that is not one of the three system function names) throws synchronously at construction (`invalid opt.sysFuncsPublic: must be an array of '[sys:getFuncList]', '[sys:getTableTags]', '[sys:polling]'`,`invalid opt.sysFuncsPublic[0]: must be one of '[sys:getFuncList]', '[sys:getTableTags]', '[sys:polling]'`); it never falls back to the default (`null` counts as not given). An empty array is valid and means every system function, including the function list, needs an identity. The array is copied at construction; changing it afterwards has no effect.
* The gate is independent of `useDbOrm`.

```alias
let wsrv = new WServHapiServer({
    //...
    getUserIdByToken: async (token) => { //fully verify the token, return the user id, or '' when there is no identity
        return await verifyAndGetUserId(token)
    },
    sysFuncsPublic: ['[sys:getFuncList]'], //recommended once the frontend sends the token
})
```

### Changing identity needs a new frontend connection
The identity of the polling is bound to the `clientId` of the frontend connection. If the `getToken` of a connected frontend starts returning the token of **another** user, the polling of that connection is rejected (server `error` reason `clientId belongs to another userId`) and no pushes arrive, until the old binding is released when that `clientId` goes offline (about 10 seconds after its last accepted polling; in our check the polling was accepted again under the new identity after about 9 seconds, and a table change made inside that window was never delivered afterwards). The binding is by user, not by token: another token of the **same** user changes nothing. A frontend that started without a token is bound to the empty identity (when polling is public); its next polling which carries a valid token is accepted at once and bound to that user, and the broadcasts sent in between are received as usual, so logging in on the same connection needs nothing more. With `sysFuncsPublic: ['[sys:getFuncList]']`, a connection that loses its token is rejected by the gate itself (reason `empty userId`) and stays rejected. To change from one user to another or to no user (for example log out, then log in as another user), reload the page or stop the frontend (`clearBroadcast` and `clearSync`) and create a new `WServHapiClient`; do not only change what `getToken` returns.

### Dependencies
`w-serv-webdata` is now required at `^1.1.16` (which requires `w-serv-broadcast` `^1.1.11`).

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-serv-hapi/WServHapiServer.html).