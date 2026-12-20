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
| WServHapiClient | [opt], [opt.url], [opt.apiName], [opt.useWaitToken], [opt.getToken], [opt.tokenType], [opt.sizeSlice], [opt.timeout], [opt.retryMain], [opt.retryUpload], [opt.retryDownload], [opt.getServerMethods], [opt.recvData], [opt.getRefreshState], [opt.getRefreshTable], [opt.getBeforeUpdateTableTags], [opt.getAfterUpdateTableTags], [opt.logDetail], [opt.funLog], [opt.onTrace], [opt.useShowLog] | Hapi瀏覽器端之資料控制與同步器 |
| WServHapiServer | [opt], [opt.port], [opt.corsOrigins], [opt.useInert], [opt.pathStaticFiles], [opt.apis], [opt.apiName], [opt.pathUploadTemp], [opt.tokenType], [opt.sizeSlice], [opt.sizeMsg], [opt.delayForSlice], [opt.verifyConn], [opt.getUserIdByToken], [opt.sysFuncsPublic], [opt.useDbOrm], [opt.kpOrm], [opt.operOrm], [opt.authorizeExec], [opt.tableNamesExec], [opt.methodsExec], [opt.tableNamesSync], [opt.kpFunExt], [opt.fpTableTags], [opt.genTag], [opt.logDetail], [opt.funLog], [opt.onTrace], [opt.useShowLog] | Hapi伺服器端之資料控制與同步器 |

<!-- wpt:api:end -->

## Parts
`w-serv-hapi` includes 2 parts: 
* `w-serv-hapi-server`: for nodejs server
* `w-serv-hapi-client`: for nodejs and browser client

## Identity verification
`w-serv-hapi` does not verify tokens. It only calls the functions you inject at each gate; when a function is not injected, the default is to allow or to treat the caller as having no identity (`verifyConn` not given allows every connection, `getUserIdByToken` defaults to returning an empty string). You must verify completely on your own:
* `verifyConn`: verifies the token of the connection (the user exists in your system, is enabled, and is authorized by the deployer).
* `getUserIdByToken`: resolves the executing identity from the token the frontend sends (the value of the frontend `getToken`, carried in the fixed key `__sysToken__` of every request, including the polling of the realtime synchronization; the polling of a frontend component published earlier carries no token, is treated as having no identity, and is not looked up). **This is the step that verifies the identity**, so it must be as complete as `verifyConn`: do not only decode the token or only look up the id. The token of this function comes from the request body, a different source than the one `verifyConn` verifies, so both identities must be fully verified.
* `authorizeExec`: authorizes table operations (denied by default; allow by an explicit whitelist of methods).
* `apis` routes do not pass through `verifyConn`, and `kpFunExt` functions do not pass through `authorizeExec`: guard each of them yourself, including role or membership checks at the function level.
* `sysFuncsPublic`: decides which system functions (`[sys:getFuncList]`, `[sys:getTableTags]`, `[sys:polling]`) may be called without an identity (see Upgrade Notes).

## Diagnostic output
`w-serv-hapi` writes its own diagnostic output through the shared diagnostic module of `wsemi` (`getDiag`; rule R-DIAG-01 in the `wsemi` repository, cross-package spec *Diagnostic output and masking*) and implements no masking of its own. The options `logDetail` and `funLog` (server and frontend) apply to it, and they are also forwarded as is to `w-serv-webdata` together with `onTrace` (the server forwards the whole option object; the frontend does too, and checks the types of `logDetail` and `funLog` up front so that `useWaitToken: true` throws the same errors as `false`). What `w-serv-webdata` prints by default (a fixed label and a summary without data values, user ids, tokens or error text), what `logDetail: true` restores, which credentials are masked as `***`, and the limits are defined by `w-serv-webdata` (see its README, *Diagnostic output*); `w-serv-hapi` follows the same interface for its own output:
* **The diagnostic output of `w-serv-hapi` itself is of two kinds.** The first is the content of an `error` event when nobody listens to the `error` event of the returned object (it includes errors forwarded from the layers below and values rejected by your functions, such as `getUserIdByToken`, and on the frontend the value thrown or rejected by `getToken`). By default it prints only a fixed label and a safe summary, never the error text or any value you supplied: `console.error('[w-serv-hapi] error', { from: 'downstream', errType: 'Error', errCode: 'ECONNREFUSED' })`. `from` is a fixed word for the source (server: `downstream` for the layers below, `clear` for releasing the downstream resources, `start` for a failed start, `stop` for a failed stop; frontend: `getToken`, `startSync`), `errType` is the error class (`string`, `object`, ... for other values) and `errCode` is a system or Node error code from a fixed whitelist (for example `EADDRINUSE`), present only when the error has one.
* `logDetail: true` restores the detail: `console.error('[w-serv-hapi] error', detail)`, where `detail` is a copy of the error with credentials masked as `***` (URL credentials `scheme://user:password@host`, `password=...`, `token=...`, `Authorization: ...`, `Bearer ...`). `w-serv-hapi` holds no secret value (the token returned by `getToken` is remembered by `w-serv-webdata`), so a bare password or token string without such a form is not recognized and error texts, user ids and the like then show up: use it for debugging, not for production logs.
* `funLog(label, safe, detail)` takes over: when given, the output goes only to it (label `'[w-serv-hapi] error'`, `safe` as above, `detail` as masked above) and nothing is written to the console. Its throw and the rejection of the promise it returns are swallowed.
* The second kind is the report of a synchronous throw of your own `error` listener: `wsemi`'s `evEmit` catches it, so the process does not crash and `ready` / `stop` are not affected. It follows the same options. By default: `console.error('[wsemi w-serv-hapi] listener threw', { errType: 'Error' })`, never the thrown value. `logDetail: true` prints `{ event, err }` instead, with `err` (the value your listener threw) masked as above. `funLog(label, safe, detail)` takes it over in the same way (label `'[wsemi w-serv-hapi] listener threw'`) and nothing is written to the console.
* When an `error` listener is attached and does not throw, the event is dispatched as before and neither the console nor `funLog` is used. The value handed to your `error` listener is not changed by `w-serv-hapi` (it is the value of the layer below), except the value thrown or rejected by your `getToken` while the frontend waits for a token (`useWaitToken: true`): it is masked before it is emitted (a value without credentials is passed as is, the same object), as `w-serv-webdata` masks the errors of `getToken` once the data synchronization is built.
* The other console lines (`Server running at: ...`, the number of clients, `waiting token...`, `get token`) are not error output: they are fixed text, the port, the server address and a number of clients, with no value from outside, controlled by `useShowLog` and not by `logDetail` / `funLog`.
* Output of the layers below that `w-serv-hapi` does not own is not covered (`w-conver-hapi`, `w-serv-broadcast`, `w-sync-webdata` print or emit their own).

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
        apis: [],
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
    useDbOrm: true, //開啟資料通道
    kpOrm,
    operOrm: (userId, tableName, methodName, input) => kpOrm[tableName][methodName](input),
    authorizeExec: ({ userId, methodName }) => userId === 'user-1' && methodName === 'select', //預設拒絕
    tableNamesExec: ['tabA'],
    tableNamesSync: ['tabA'],
    getUserIdByToken: (token) => (token === 'token-1' ? 'user-1' : ''), //須完整驗證token
    kpFunExt: { add: (userId, { a, b }) => a + b }, //不經authorizeExec, 須自行把關
    sysFuncsPublic: ['[sys:getFuncList]'], //無身分者取不到同步表時間戳與廣播
    //正式部署另須給verifyConn驗證連線之token(未給時全部放行)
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
Requires `w-serv-webdata ^1.1.20`, `w-conver-hapi ^2.1.12` and `wsemi ^1.9.33`. Diagnostic output and masking now come from the shared module of `wsemi`; no compatibility with the earlier output is kept. What you may notice:
* **The console output of `w-serv-hapi` when no `error` listener is attached is now a safe summary by default** (server and frontend). It was `console.error('[w-serv-hapi]', value)` with the (credential-masked) value of the event, which could still carry the rejected value of `getUserIdByToken`, the value thrown by `getToken`, user ids and other text you supplied. It is now `console.error('[w-serv-hapi] error', { from, errType, errCode })` without any text (see *Diagnostic output*). Code that reads the error text from this console line (for example log filters matching the message after `[w-serv-hapi]`) must attach an `error` listener, or set `logDetail: true` (masked detail as the second argument) or `funLog` (label, safe, detail). The first argument is now `'[w-serv-hapi] error'` instead of `'[w-serv-hapi]'`; a substring match on `[w-serv-hapi]` still works. `logDetail` and `funLog` therefore now apply to the output of `w-serv-hapi` itself as well, in addition to being forwarded to `w-serv-webdata`.
* **The mask text of the diagnostic output is `***` instead of `[token]`** (`funLog` detail and `logDetail` output of `w-serv-webdata`). Code that matches the literal `[token]` in logs must be changed. Credentials other than tokens (URL credentials, `password=...`, `Authorization`, `Bearer`) are masked as well, and a token shorter than 4 characters is not masked.
* **Error values of the data channel are masked** (`w-serv-webdata`): the `error` events of the server, the rejected values of frontend requests and the `{ state: 'error', msg }` returned to the frontend (for example the rejection of `authorizeExec`, `getUserIdByToken`, a `kpFunExt` function or your ORM) are replaced by a masked copy when they contain credentials or a recently seen token; a value without them is passed as is (same object). Fixed messages such as `permission denied` are never changed.
* **Frontend with `useWaitToken: true`**: the `error` event for a `getToken` that throws or rejects carries a masked copy (same class, the original is unchanged) when the value contains credentials; a value without credentials is the same object as before.
* New option `onTrace` (server and frontend) is forwarded to `w-serv-webdata` and from there to `w-serv-broadcast`. It is not forwarded to `w-conver-hapi`, whose frontend has an option of the same name for retry and polling events.

## Upgrade Notes

### w-serv-webdata ^1.1.16: system functions, `sysFuncsPublic` (compatible default)
`w-serv-hapi` forwards the new option `sysFuncsPublic` to `w-serv-webdata` as is (the whole option object is forwarded; nothing is defaulted or validated by `w-serv-hapi`).
* **Default is unchanged: all three system functions are public.** When `sysFuncsPublic` is not given (undefined or null), a frontend without a token, and frontends built with components published earlier (whose polling carries no token), still bind, synchronize tables and receive pushes exactly as before.
* **Recommended: set it explicitly** once your frontend uses a component that carries the token (the frontend `getToken` is also called for every polling round and its value is sent in `__sysToken__`). With `sysFuncsPublic: ['[sys:getFuncList]']`, a caller without a valid identity cannot get the table timestamps (`[sys:getTableTags]`) or the broadcasts (`[sys:polling]`), while a caller with a valid token works as usual. A caller without an identity is answered with a fixed `permission denied` message (polling: `[sys:polling] permission denied`), and the reason is reported through the server `error` event (`{ msg: 'permission denied', func }`; polling: `{ msg: '[sys:polling] permission denied', err: 'empty userId' }`). If `getUserIdByToken` throws or rejects, the call is always rejected, even for a function listed in `sysFuncsPublic`: an ordinary call is answered with the rejected value (and the value is reported through the `error` event), while polling is answered with the same fixed message and reported as `{ msg: '[sys:polling] verifyPolling error', err: <the value> }`.
* A deployment whose `getUserIdByToken` always returns an empty string (for example a single sign-on service whose login page is used before logging in) must keep the default, or list exactly the system functions that the not-logged-in frontend needs and that carry nothing sensitive.
* A value that is given but invalid (not an array, or an element that is not one of the three system function names) throws synchronously at construction (`invalid opt.sysFuncsPublic`, `invalid opt.sysFuncsPublic[0]`, ...); it never falls back to the default (`null` counts as not given). An empty array is valid and means every system function, including the function list, needs an identity. The array is copied at construction; changing it afterwards has no effect.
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
The identity of the polling is bound to the `clientId` of the frontend connection. If the `getToken` of a connected frontend starts returning the token of **another** user, the polling of that connection is rejected (server `error` reason `clientId belongs to another userId`) and no pushes arrive, until the old binding is released when that `clientId` goes offline (about 10 seconds after its last accepted polling; in our check the polling was accepted again under the new identity after about 9 seconds, and a table change made inside that window was never delivered afterwards). The binding is by user, not by token: another token of the **same** user changes nothing. With the default (all three public), a frontend that started without a token is also bound (to the empty identity), so logging in on the same connection is rejected the same way. With `sysFuncsPublic: ['[sys:getFuncList]']`, a connection that loses its token is rejected by the gate itself (reason `empty userId`) and stays rejected. To change identity (for example log out, then log in as another user), reload the page or stop the frontend (`clearBroadcast` and `clearSync`) and create a new `WServHapiClient`; do not only change what `getToken` returns.

### Dependencies
`w-serv-webdata` is now required at `^1.1.16` (which requires `w-serv-broadcast` `^1.1.11`).

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-serv-hapi/WServHapiServer.html).