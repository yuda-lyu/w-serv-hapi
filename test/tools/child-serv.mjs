import fs from 'fs'
import path from 'path'
import { Readable } from 'stream'
import WServHapiServer from '../../src/WServHapiServer.mjs'


/**
 * 由test/api-keep-serving.test.mjs以fork執行之伺服器子行程
 *
 * why 用子行程: 「服務照常」須由另一行程觀察, 測試行程與被測之伺服器互不影響
 * 環境變數: W_PORT為監聽port, W_FD為暫存資料夾
 * 與父行程以IPC溝通: 就緒時送{ ready: true }, 收到任一訊息回{ events, nOpen, nClose }並歸零; IPC中斷即自行結束
 *   events為error事件之文字, nOpen與nClose為download監聽器交出與已關閉之串流數
 * 不掛uncaughtException與unhandledRejection之監聽, 使未處理之拒絕得由父行程觀察
 */


let port = Number(process.env.W_PORT)
let fd = process.env.W_FD
let events = []
let nOpen = 0
let nClose = 0


//genStream, 產生內容固定為10位元組之串流, opt為覆寫其開啟或關閉之函數
let genStream = (opt = {}) => {
    return new Readable({
        read() {
            this.push('0123456789')
            this.push(null)
        },
        ...opt,
    })
}


//streams, download監聽器依fileId交出之串流
let streams = {

    //正常
    'ok': () => genStream(),

    //開啟失敗: 檔案不存在
    'open-missing': () => fs.createReadStream(path.resolve(fd, 'not-exist')),

    //開啟失敗: 交出後過一段時間才失敗
    'open-later': () => genStream({
        construct(cb) {
            setTimeout(() => {
                cb(new Error('open failed'))
            }, 30)
        },
    }),

    //關閉失敗
    'close': () => genStream({
        destroy(_, cb) {
            cb(new Error('close failed'))
        },
    }),

}


let wsrv = new WServHapiServer({
    port,
    useInert: false,
    useShowLog: false,
    pathUploadTemp: `${fd}/uploadTemp`,
    fpTableTags: `${fd}/tableTags.json`,
    verifyConn: async ({ authorization }) => authorization === 'Bearer ok',
    getUserIdByToken: async () => 'id-for-admin',
    apis: [
        { method: 'POST', path: '/public', gate: 'public', handler: (req) => ({ got: req.payload }) },
        { method: 'POST', path: '/login', gate: 'login', handler: (req) => ({ got: req.payload }) },
    ],
})
wsrv.on('error', (err) => {
    events.push(err instanceof Error ? err.message : String(err))
})
let inst = await wsrv.getInstWConverServer()
inst.on('download', ({ fileId }, pm) => {
    let streamRead = streams[fileId]()
    nOpen += 1
    streamRead.on('close', () => {
        nClose += 1
    })
    pm.resolve({ streamRead, filename: 'f.bin', fileSize: 10, fileType: 'application/octet-stream' })
})
await wsrv.ready()


process.on('message', () => {
    process.send({ events, nOpen, nClose })
    events = []
    nOpen = 0
    nClose = 0
})
process.on('disconnect', () => {
    process.exit(0)
})
process.send({ ready: true })
