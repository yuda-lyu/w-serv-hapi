import fs from 'fs'
import path from 'path'
import Hapi from '@hapi/hapi'
import Inert from '@hapi/inert'
import chkPath from 'wsemi/src/chkPath.mjs'
import fsRealPath from 'wsemi/src/fsRealPath.mjs'
import isPathInside from 'wsemi/src/isPathInside.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isCallbackFun from 'wsemi/src/isCallbackFun.mjs'
import isPlainObj from 'wsemi/src/isPlainObj.mjs'
import isarr from 'wsemi/src/isarr.mjs'
import isstr from 'wsemi/src/isstr.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import iseobj from 'wsemi/src/iseobj.mjs'
import evem from 'wsemi/src/evem.mjs'
import evEmit from 'wsemi/src/evEmit.mjs'
import getDiag from 'wsemi/src/getDiag.mjs'
import getErrorMessage from 'wsemi/src/getErrorMessage.mjs'
import createServGate from 'w-serv-gate/src/createServGate.mjs'
import WConverhpServer from 'w-conver-hapi/src/WConverhpServer.mjs'
import WServWebdataServer from 'w-serv-webdata/src/WServWebdataServer.mjs'


//KEYS, 由本套件讀取之選項(讀後交給下層者亦在內), 其餘之鍵(含debug以外之未知鍵)經rd.rest整包轉交w-serv-webdata
let KEYS = ['port', 'corsOrigins', 'useInert', 'pathStaticFiles', 'apis', 'verifyConn', 'checkTimeoutMs', 'apiName', 'pathUploadTemp', 'tokenType', 'sizeSlice', 'sizeMsg', 'maxNodes', 'maxSizeUpload', 'delayForSlice', 'genTag', 'useShowLog', 'onTrace', 'logDetail', 'funLog']

//KEYS_CONVER, 其中只供w-conver-hapi使用而原樣轉交者
let KEYS_CONVER = ['apiName', 'pathUploadTemp', 'tokenType', 'sizeSlice', 'sizeMsg', 'maxNodes', 'maxSizeUpload', 'delayForSlice']

//snapOf, 取一般物件與陣列之副本, 其餘(函數、類別實例、Buffer等)為原值; depth為再往下之層數, 至0為原值(自我參照者亦止於此); keyRef為保留原參照之鍵
let snapOf = (v, depth, keyRef = '') => {
    if (depth === 0) {
        return v
    }
    if (isarr(v)) {
        return v.map((x) => snapOf(x, depth - 1))
    }
    if (!isPlainObj(v)) {
        return v
    }
    return Object.fromEntries(Object.entries(v).map(([k, x]) => {
        return [k, k === keyRef ? x : snapOf(x, depth - 1, k === 'options' ? 'bind' : '')] //options.bind為處理函數之this, hapi亦保留其原參照
    }))
}

//snapApis, 建構當下之路由定義(R17): 檢查與註冊分兩次進行(R18), 兩次皆用此副本, 使其間改動opt.apis(增減元素、改寫gate或options)不影響註冊結果, 且每鍵只讀一次
//以Array.from走訪, 空位成undefined而由w-serv-gate指出第幾項; map與some等略過空位
let snapApis = (apis) => {
    try {
        return Array.from(apis, (v) => snapOf(v, 6))
    }
    catch (err) { //讀取拋錯之屬性, 不轉出使用端之原文
        throw new Error('invalid opt.apis: must be a readable value')
    }
}

//isInertRoute, 路由是否以@hapi/inert之處理函數(directory、file)回應
let isInertRoute = ({ handler }) => {
    return isPlainObj(handler) && ('directory' in handler || 'file' in handler)
}

//PRE_STOP_ERROR, w-conver-hapi之stop失敗時其error事件文字之前綴
let PRE_STOP_ERROR = 'stop server error: '

//isPlainPath, 自某項目往上至靜態夾之各層是否皆不是連結且位於同一磁碟區; 任一層取不到狀態者為否
let isPlainPath = (fdStatic, fp) => {
    let dev = null
    try {
        for (let p = path.resolve(fp); p.length >= fdStatic.length; p = path.dirname(p)) {
            let st = fs.lstatSync(p)
            if (st.isSymbolicLink() || (dev !== null && st.dev !== dev)) {
                return false
            }
            if (p === fdStatic) {
                return true
            }
            dev = st.dev
        }
    }
    catch (err) {}
    return false
}

//genIsInUploadTemp, 產生「靜態夾內之某項目是否為上傳暫存夾本身或位於其內」之判定函數(R25), pathUploadTemp為使用端所給之值
//判定同w-conver-hapi之自建靜態路由(其只用於自建伺服器, 且未匯出判定函數): 以兩者之實際位置比較, 不比路徑字串, 因同一項目可有不同寫法
//實際位置取不到者(占用等): 途中沒有連結者以路徑與檔案識別判定, 有連結或某層狀態讀不到者無從判定而視為在內
//path與fs由本函數交給isPathInside: 未給者其以process.getBuiltinModule取得, 沒有該函數之執行環境(Node 20.16、22.3以前)即拋錯, 全部靜態檔都會被視為在內
let genIsInUploadTemp = (pathUploadTemp) => {

    //未給者取w-conver-hapi之預設(由test/api-static-upload-temp.test.mjs守住); 給了而無效者其不建立資料夾且上傳一律拒絕, 沒有暫存夾故恆為否
    let fdTemp = pathUploadTemp === undefined || pathUploadTemp === null ? './uploadTemp' : pathUploadTemp
    if (chkPath(fdTemp, 'pathUploadTemp', { nonBlank: true }) !== '') {
        return () => false
    }

    return (fdStatic, fp) => {
        try {
            let fdTempReal = fsRealPath(fdTemp)
            let fpReal = fsRealPath(fp)
            if (fdTempReal !== null && fpReal !== null) {
                return isPathInside(fdTempReal, fpReal, { includeSelf: true, path })
            }
            return !isPlainPath(fdStatic, fp) || isPathInside(fdTemp, fp, { includeSelf: true, byFile: true, path, fs })
        }
        catch (err) {
            return true
        }
    }
}


/**
 * Hapi伺服器端之資料控制與同步器
 *
 * 身分驗證責任(跨套件原則,見自有套件庫主控之 dspec「使用者身分驗證原則」): 本套件不驗證token, 只於各關卡呼叫使用方注入之函數; 未注入時之預設為放行或無身分(verifyConn未給即全部放行並於建構時提示一則、getUserIdByToken預設回空字串).
 * 使用方須自行完整驗證——verifyConn驗連線之token(含本系統使用者存在、啟用、部署方授權); getUserIdByToken反查執行身分, 即驗證身分, 須同等完整, 不可只解碼或只查id; authorizeExec授權表操作(預設拒絕); apis之路由以gate宣告, 'login'者經verifyConn, 'public'者本套件不驗證, 與不經authorizeExec之kpFunExt皆須各自把關, 含函數層級之角色或成員檢查.
 * 系統函數([sys:getFuncList]、[sys:getTableTags]、[sys:polling])之身分關卡由opt.sysFuncsPublic決定(原樣轉傳w-serv-webdata): 預設三者皆公開以相容既有前端元件, 使用方應於前端改用帶token之元件(WServHapiClient之getToken, 輪詢亦帶之)後顯式設為只公開['[sys:getFuncList]'], 使無有效身分者取不到同步表時間戳與廣播; 未登入須能進登入頁者須列出確實需要者. 輪詢之身分經getUserIdByToken每輪反查(已發布之舊前端元件之輪詢未帶token, 以無身分處理而不反查)並與clientId綁定: 以無身分綁定者, 其後帶有效身分之輪詢即放行並改綁; 同一前端連線中途換成他人身分或由有身分變無身分者會被拒絕, 換身分請重新載入頁面或重建前端連線.
 *
 * 未命中任何路由之請求: 不帶本體者照hapi回覆404; 帶本體者於收取本體之前即回覆同樣之404(路徑含無法解碼之跳脫碼者400)並關閉連線, 使用端之onPreResponse看到者為一般回應而非Boom. 以onRequest改寫網址者須於建構後立即經getServer註冊, ready之後才註冊者, 帶本體之請求以改寫前之網址判定.
 *
 * 請求本體之後還有不合語法之內容者, 回400(或該路由既定之拒絕)而服務照常. download監聽器交出之串流於開啟或關閉時失敗者, 服務照常.
 *
 * @class
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件，給了類別實例、陣列、字串、函數等時拋錯('invalid opt: must be a readable object')，各選項只於建構時讀取一次，其後改動opt不影響，預設{}
 * @param {Integer} [opt.port=8080] 輸入Hapi伺服器通訊port，須為1至65535之整數，十進位之數字字串亦可，無效時取預設，opt.debug為true時提示，預設8080
 * @param {Array} [opt.corsOrigins=['http://localhost']] 輸入允許跨域呼叫之網域陣列，給予['*']代表允許外部任意網域跨域('*'須單獨出現)。給予單一字串時視為只含該網域之陣列；給予false或[](含只有空字串者)代表停用跨域：不回應CORS標頭，瀏覽器無法跨來源讀取回應(伺服器端之存取控制仍由verifyConn決定)；陣列中之空字串會被忽略。未給(undefined或null)時取預設；給予其他值時建構即同步拋錯('invalid opt.corsOrigins: must be false, a string or an array')，不會退回預設；陣列含非字串之元素(含空位)者拋錯並指出第幾項('invalid opt.corsOrigins[<i>]: must be a string')；陣列之內容讀取即拋錯者拋出'invalid opt.corsOrigins: must be a readable array'；'*'與其他網域並存者由hapi於建構時同步拋錯。允許跨域時，回應以Access-Control-Expose-Headers曝露Return-Type、Return-Msg、Return-Retryable、Content-Disposition四個標頭，使前端(browser)與API不同源時download仍可讀取成敗與檔名，預設['http://localhost']
 * @param {Boolean} [opt.useInert=true] 輸入是否使用@hapi/inert提供pathStaticFiles資料夾下之靜態檔案，靜態檔案不經verifyConn，即對所有連線者公開，惟上傳暫存夾不提供(見opt.pathUploadTemp)。只決定是否提供pathStaticFiles之靜態路由：apis內以directory或file為處理函數之路由不論本值皆可用。使用端已自行載入@hapi/inert者(須於建構後立即為之)不重複載入。未給(undefined或null)時取預設；有給但非布林值(如字串'false'、數值0)時建構即同步拋錯('invalid opt.useInert: must be a boolean')，不會退回提供，預設true
 * @param {String} [opt.pathStaticFiles='dist'] 輸入當useInert=true時指定伺服器資料夾名稱。未給(undefined或null)時取預設；有給但非非空字串時不論useInert皆建構即同步拋錯('invalid opt.pathStaticFiles: must be a non-empty string')，不會改為公開預設資料夾，預設'dist'
 * @param {Array} [opt.apis=[]] 輸入額外之Hapi路由設定陣列，由w-serv-gate檢查並註冊，各條為{ method, path, gate, handler, options }。gate為必填：'public'代表本套件不驗證，處理函數自行驗證者亦寫此值(意為「本套件不驗證」而非「不需驗證」)，其本體由hapi先讀取，上限為該路由之options.payload.maxBytes(未設者為hapi之預設1MB)；'login'代表須先通過opt.verifyConn(apiType為'apis'；未給verifyConn者放行)，不通過者於讀取本體之前即回覆401。缺gate、gate為其他值，或用到不可用之設定(例如options為函數、config、options.ext.onPreAuth、options.cors.origin，全集見w-serv-gate之README〈路由之宣告〉)時建構即同步拋錯且不留資源，訊息之defs[<i>]即opt.apis[<i>]並指名方法與路徑，沒有寫或寫錯gate者一次列出全部，其餘錯誤(含陣列有空位)只列第一條；路由定義(含options)於建構時取副本，其後改動不影響：一般物件與陣列逐層取副本，至多6層(路由物件為第1層)，更深者與非一般物件(類別實例、Date、Map等)沿用原物件，於ready完成前勿改動；讀取即拋錯者(opt.apis本身或其內之鍵)拋出'invalid opt.apis: must be a readable value'；訊息所提之opt.can與opt.allowedOrigins本套件不提供：gate只有上述兩種，跨域一律用opt.corsOrigins。路徑不得與本套件之通訊路由(以`/${apiName}/`開頭之main、ulctr、slc、dwgfn、dwgf、dw)衝突，衝突或hapi不接受之設定於啟動時才拒絕：伺服器不啟動，ready以該錯誤reject並發出error事件。失敗回覆為固定之JSON本文{ err, code }，不含例外文字：驗證不通過401、Host標頭重複或不符403、Cookie或本體格式不合400、不收之Content-Type 415、本體超限413、本體未於時限內收完408、處理函數拋錯或回傳Error、undefined者500；處理函數拋出4xx之Boom者維持其狀態碼，5xx之Boom除503外一律為500；屬伺服器端之問題(5xx、verifyConn拋錯或逾時)另發一則error事件。要自訂錯誤本文或狀態碼(含501、502、504)者，於處理函數內以h.response(…).code(n)回覆，原樣送出而不發事件。以串流收本體者(options.payload.output為'stream')，請求須帶content-length且本體不得壓縮，否則回覆411、415；options.payload.parse為false者不檢查壓縮，本體原樣交給處理函數；不支援h.abandon與h.close，請改用h.response(<串流>)。使用端以server.ext掛之onPreResponse對上述失敗回覆：ready之後才註冊者不被呼叫；建構後立即註冊者看到Boom，改寫為一般回應時以改寫者為準，而該次沒有error事件。使用端經getServer自行加掛之路由不經上述檢查與驗證，其行為同hapi。給了而非陣列者取預設，opt.debug為true時提示，預設[]
 * @param {String} [opt.apiName='api'] 輸入API名稱字串，原樣轉傳w-conver-hapi，預設'api'
 * @param {String} [opt.pathUploadTemp='./uploadTemp'] 輸入暫時存放切片上傳檔案資料夾字串，原樣轉傳w-conver-hapi，由其建立資料夾並以error事件回報失敗，預設'./uploadTemp'。該夾本身與其內之任何項目不經本套件之靜態路由提供(見opt.useInert)，回應與檔案不存在者相同，不論該夾是否在pathStaticFiles之內或經連結到達；其他靜態檔不受影響，惟經連結到達而其實際位置一時讀不到者亦以不存在回應。未給(undefined或null)時取預設；有給但無效(非字串、空字串、只含空白、含NUL字元)時w-conver-hapi不建立資料夾，發一則error事件，切片上傳一律拒絕，其他功能不受影響
 * @param {String} [opt.tokenType='Bearer'] 輸入token類型字串，原樣轉傳w-conver-hapi，預設'Bearer'
 * @param {Integer} [opt.sizeSlice=1024*1024] 輸入切片上傳檔案之切片檔案大小整數，單位為Byte，原樣轉傳w-conver-hapi，須與前端之sizeSlice一致，預設為1024*1024
 * @param {Integer} [opt.sizeMsg=100*1024*1024] 輸入單次請求本體大小上限整數，單位為Byte，原樣轉傳w-conver-hapi。適用於除切片上傳外之各通訊路由，大檔案請改用切片上傳；其中/ulctr另有16MB、/dwgfn與/dw另有64KB之上限，各取與本值之小者。一律於verifyConn通過後才判定，超過上限回應413，使用端之onPreResponse看到者為一般回應而非Boom。不作用於apis(見opt.apis)，預設為100*1024*1024
 * @param {Integer} [opt.maxNodes=5000000] 輸入/main請求封包之元素數上限正整數，原樣轉傳w-conver-hapi，用以限制大量極小元素之封包解析時所需之記憶體。超過者於解析之前即拒絕，前端收到'too many elements in payload'而不重試，並發出一則error事件；計數規則與調整建議見w-conver-hapi，預設5000000
 * @param {Integer} [opt.maxSizeUpload=null] 輸入切片上傳時單一檔案之大小上限正整數，單位為Byte，原樣轉傳w-conver-hapi，超過者於寫入任何檔案之前即拒絕，前端收到'file is too large'而不重試。有給但無效時不會退回不限制：發一則error事件，上傳一律以'upload is unavailable'拒絕，其他功能不受影響，預設null為不限制
 * @param {Integer} [opt.delayForSlice=100] 輸入切片上傳檔案API用延遲響應時間，單位ms，原樣轉傳w-conver-hapi，預設100
 * @param {Function} [opt.verifyConn=()=>{return true}] 輸入呼叫API時之連線檢測函數，可使用sync或async函數，回傳嚴格等於true才放行。作用於本套件之通訊路由(含切片上傳與下載)與apis中gate為'login'者，不作用於靜態檔案與gate為'public'者。傳入物件{ apiType, authorization, query, headers, req }，兩者之鍵與內容相同，apiType於通訊路由為該路由之名稱，於apis固定為'apis'。每次呼叫限時opt.checkTimeoutMs，拋錯、reject或逾時者視為不通過並發出一則error事件；同步執行中之函數無法中斷，須回傳Promise才受時限限制。不通過時通訊路由以permission denied拒絕，apis回覆401。未給(undefined或null，含鍵名拼錯者)時全部放行，並於建構完成時提示一則(全文'[w-serv-hapi] no verification is set, anyone who can connect can use this service; set opt.verifyConn to require it'，有給opt.funLog時只交給它，否則以console.warn輸出)，刻意公開者請給()=>true；有給但非函數(含async function*)時建構即同步拋錯('invalid opt.verifyConn: must be a function')。切片上傳另須於getInstWConverServer所得實體註冊upload監聽才會受理(本套件與w-serv-webdata皆不註冊)，未註冊時於寫入pathUploadTemp之前即回應'no listener for event[upload]'並發出error事件；註冊後若未給verifyConn，匿名請求亦可呼叫切片上傳而寫入pathUploadTemp。表操作之授權另由authorizeExec負責，預設()=>{return true}
 * @param {Integer} [opt.checkTimeoutMs=10000] 輸入等候檢查函數之時限正整數，單位ms，須在1至2147483647之內，數字字串亦可。作用於verifyConn、getUserIdByToken(含輪詢之反查)、authorizeExec三個函數，每次呼叫各別計時，逾時視為不通過，其後才得到之結果捨棄；只對回傳Promise者有效，同步執行中之函數無法中斷。operOrm、kpFunExt與apis之處理函數為執行工作而非檢查，不受此限。無效時取預設，opt.debug為true時提示，預設10000
 * @param {Integer} [opt.maxClients=10000] 輸入同時在線(輪詢)之前端數上限正整數，原樣轉傳w-serv-webdata。已達上限時新前端之輪詢被拒絕，其error事件之內容含'[sys:polling] too many clients'，已在線者不受影響，有前端離線後名額即釋出，預設10000
 * @param {Function} [opt.getUserIdByToken=async()=>''] 輸入取得使用者ID的回調函數，原樣轉傳w-serv-webdata，傳入參數為前端提供之token字串(前端opt.getToken之值)，可使用sync或async函數，須回傳字串，取不到使用者時回傳空字串(undefined、null視同空字串)，回傳其他非字串者拒絕該次呼叫；每次呼叫限時opt.checkTimeoutMs。此即驗證身分之步驟，須完整驗證(token有效、本系統使用者存在且啟用、部署方授權)，不可只解碼或只查id，與verifyConn所驗證者同等完整；其token取自請求內容(固定鍵__sysToken__)，與verifyConn所驗證者為不同來源，兩個身分各自須經完整驗證。系統函數與輪詢亦經此反查(帶token鍵之輪詢每輪反查一次；已發布之舊前端元件之輪詢未帶token鍵，以無身分處理而不反查)，預設回空字串即無身分，是否放行見sysFuncsPublic。拋錯、reject或逾時時一律拒絕該次呼叫(含列於sysFuncsPublic者)並發出error事件：一般呼叫拋出Error或逾時者前端只收到'permission denied'，以字串等非Error之值reject者其值原樣成為前端之拒絕值；輪詢則前端只見固定訊息'[sys:polling] permission denied'，伺服端error事件為{ msg: '[sys:polling] verifyPolling error', err: 其值 }。未給時由w-serv-webdata於建構時提示一則；有給但非函數時建構即同步拋錯，預設async()=>''
 * @param {Array} [opt.sysFuncsPublic=['[sys:getFuncList]','[sys:polling]','[sys:getTableTags]']] 輸入無須身分即可呼叫之系統函數名陣列，原樣轉傳w-serv-webdata(1.1.16起)，元素須為'[sys:getFuncList]'(函數名稱清單)、'[sys:getTableTags]'(同步表名與時間戳)、'[sys:polling]'(輪詢，取走該前端之廣播，含同步表時間戳廣播與部署方broadcast之內容)之一。列於其中者getUserIdByToken得空字串亦放行，未列者須得非空字串，否則拒絕：呼叫回應permission denied，輪詢則前端只見固定訊息'[sys:polling] permission denied'，原因經error事件供稽核。預設三者皆公開(相容既有行為：已發布之前端元件輪詢不帶token，預設收緊會使其即時同步失效)；框架預設為放行，使用方須自行設定——建議使用端於前端改用帶token之元件後，顯式設為只公開['[sys:getFuncList]']，使無有效身分者取不到同步表時間戳與廣播；空陣列則連函數名稱清單亦須身分。getUserIdByToken固定回空字串或沿用預設之部署(例如未登入須能進登入頁之單一登入系統)於嚴格設定下須列出前端未登入時要呼叫者(通常為三者)，否則前端因輪詢被拒絕而永不綁定。輪詢之身分與clientId綁定(以userId而非token計，同一使用者換另一枚token不受影響)：以無身分綁定者(例如前端首輪token未備妥)，其後帶有效身分之輪詢即放行並改綁為該身分，其間之廣播照常取得；同一前端連線(同一clientId)中途改以他人身分或改以無身分輪詢會被拒絕，error事件原因為'clientId belongs to another userId'，嚴格設定下改以無身分者則先被關卡拒絕(原因'empty userId')且之後仍被拒絕。被拒絕之輪詢不刷新在線身分，至舊綁定因該clientId逾時離線(通常約10～12秒)解除為止，期間之表變更推播不補送，故換身分(例如登出再以他人登入)請重新載入頁面或重建前端連線(新clientId)，不可只改getToken之回傳值。與useDbOrm無關；未給(undefined或null)時取預設；有給但非陣列或元素非上述三者之一時建構即同步拋錯(例如invalid opt.sysFuncsPublic[0]: must be one of '[sys:getFuncList]', '[sys:getTableTags]', '[sys:polling]')，建構後修改原陣列不生效，預設['[sys:getFuncList]','[sys:polling]','[sys:getTableTags]']
 * @param {Boolean} [opt.useDbOrm=false] 輸入是否開啟資料通道，原樣轉傳w-serv-webdata。給予true代表前端可直接呼叫由tableNamesExec與methodsExec組成之表操作(例如'tabA.select')，並自動同步tableNamesSync所指定之資料表至前端，此時operOrm、tableNamesExec、authorizeExec為必填，未給或無效時建構即同步拋錯。未指定(非布林值)時視為false，此時若給了operOrm、tableNamesExec、methodsExec、authorizeExec、kpOrm或tableNamesSync，建構即同步拋錯，預設false
 * @param {Object} [opt.kpOrm=null] 輸入各資料表的操作物件，原樣轉傳w-serv-webdata，用以提供由tableNamesSync指定資料表的change事件，key為表名而值為該表的操作器實體(可使用例如WOrmMongodb等建立)。useDbOrm=true時必填且須為物件，否則建構即同步拋錯；為空物件時不同步；tableNamesSync之各表須在其中且可監聽change事件，否則建構時同步拋錯，預設null
 * @param {Function} [opt.operOrm=null] 輸入各資料表的操作通用接口函數，原樣轉傳w-serv-webdata，傳入參數依序為userId、tableName、methodName、input，用以執行tableNamesExec所指定資料表之例如'select'、'insert'、'save'、'del'。前端呼叫表操作時須先通過authorizeExec授權才會呼叫operOrm，operOrm不負責授權。拋出Error者前端只收到'can not execute function'，原錯誤見error事件；要把原因回給前端者以字串等非Error之值reject，其值原樣成為前端之拒絕值。useDbOrm=true時必填，預設null
 * @param {Function} [opt.authorizeExec=null] 輸入資料表操作之授權函數，原樣轉傳w-serv-webdata，useDbOrm=true時必填。前端呼叫表操作時，於呼叫operOrm之前傳入物件{ userId, tableName, methodName, input }，可使用sync或async函數。採預設拒絕，回傳值須嚴格等於true才放行，其他值一律拒絕並回應'permission denied'且不呼叫operOrm；每次呼叫限時opt.checkTimeoutMs，拋出Error或逾時者前端亦只收到'permission denied'而發出error事件，以字串等非Error之值reject者其值原樣成為前端之拒絕值。userId取不到時為空字串，宜拒絕；methodName宜以白名單判斷。不作用於kpFunExt與系統函數，回傳非true之拒絕不發出error事件。同步資料時前端以不帶參數之表操作select取整表，故tableNamesSync內之表其select須對所有連線者放行，否則被拒絕之前端取不到該表資料(既有資料維持不變)，且每次重抓皆於前端發出error事件，預設null
 * @param {Array} [opt.tableNamesExec=null] 輸入指定能被操作的表名陣列，原樣轉傳w-serv-webdata，各元素須為非空字串，useDbOrm=true時必填(可為空陣列)，否則建構即同步拋錯，預設null
 * @param {Array} [opt.methodsExec=['select','insert','save','del']] 輸入指定綁定操作器的方式陣列，原樣轉傳w-serv-webdata，各元素須為非空字串，可選'select'、'insert'、'save'、'del'、'delAll'。未給時取預設['select', 'insert', 'save', 'del']；useDbOrm=true時若有給須為陣列，否則建構即同步拋錯
 * @param {Array} [opt.tableNamesSync=null] 輸入指定能被同步的表名陣列，原樣轉傳w-serv-webdata，各元素須為非空字串。各表須在kpOrm中且可監聽change事件；前端以表操作select取同步資料，故各表亦須在tableNamesExec中且methodsExec含'select'(kpFunExt提供之同名函數不算)，違反者建構即同步拋錯；未給時不同步，預設null
 * @param {Object} [opt.kpFunExt=null] 輸入額外擴充執行函數物件，原樣轉傳w-serv-webdata，須為一般物件(類別實例、以其他物件為原型者拋錯)，key為函數名而值為函數(值非函數時建構即同步拋錯)，函數第1參數為userId(取不到時為空字串)，之後為前端給予之參數，每次呼叫至多1000個，大量資料請放於單一陣列。不經authorizeExec須各自把關。函數名須能被前端綁定：路徑不得為空或有空段，各段不得為'__proto__'、'constructor'、'prototype'，不得以'[sys:'開頭，頂層名不得為表名(例如表名為'tabA'時，'tabA'、'tabA.count'、'tabA[select]'皆不可)，且不同函數名不得解析為同一路徑或互為前綴(例如'a'與'a.b')，違反者建構時同步拋錯，預設null
 * @param {String} [opt.fpTableTags='./tableTags.json'] 輸入儲存各資料表時間戳檔案路徑串，原樣轉傳w-serv-webdata，有給但非非空字串時建構即同步拋錯，預設'./tableTags.json'
 * @param {Function} [opt.genTag=()=>'{random string}'] 輸入產生不重複識別碼函數，轉傳w-serv-webdata，須同步回傳非空字串：建構時拋錯或回傳其他值者建構失敗，建構完成後拋錯或回傳其他值者改用內建產生器之值並發出error事件。給了而非函數者視為未給，取預設，opt.debug為true時提示，預設()=>'{random string}'
 * @param {Boolean} [opt.logDetail=false] 輸入診斷輸出是否還原為完整細節(含資料值與錯誤原文，供除錯)，作用於本套件自身之診斷輸出(見opt.funLog與@returns)，並交給w-serv-webdata與w-conver-hapi(介面同wsemi之getDiag)。預設false時診斷輸出只含固定標籤與不含資料值、使用者id、token及錯誤原文之摘要(本套件自身者為標籤'[w-serv-hapi] error'加安全摘要，見opt.funLog)；憑證與token(網址帳密、password、token、Authorization、Bearer等鍵值，及w-serv-webdata所記住之token)無論如何皆遮罩為'***'(由wsemi之getDiag提供，範圍與限制見w-serv-webdata之opt.logDetail)。給了而非布林值者視為未給，取預設，opt.debug為true時提示，預設false
 * @param {Function} [opt.funLog=null] 輸入診斷輸出函數(label, safe, detail)，作用於本套件自身之診斷輸出，並交給w-serv-webdata與w-conver-hapi。給予時診斷輸出只交給它而不寫console：label為固定標籤，safe為不含資料值之摘要，detail為完整細節(含資料值與錯誤原文，憑證與token已遮罩為'***'；無細節者不傳)，供使用端遮罩或轉送至自己的日誌；其拋錯與回傳promise之reject皆被吞下，不影響本套件流程。給了而非函數者視為未給，取預設，opt.debug為true時提示。涵蓋本套件、w-serv-webdata與w-conver-hapi之診斷輸出，不涵蓋其他下層(w-serv-broadcast、w-sync-webdata)自身之輸出。本套件自身之診斷輸出共三項：①回傳之事件物件無error監聽者時之error事件內容(含下層送來者與使用端函數如getUserIdByToken之拒絕值)——label為固定標籤'[w-serv-hapi] error'，safe為{ from, errType, errCode }(from為固定詞彙之來源別：downstream下層轉送、route為apis之路由屬伺服器端之錯誤、verifyConn為apis之verifyConn拋錯或逾時、clear釋放下游資源失敗、start啟動失敗、stop停止失敗；errType為錯誤類別；errCode為白名單內之系統與Node錯誤代碼，例如EADDRINUSE；皆不含錯誤訊息文字與資料值)，detail為遮罩後之錯誤細節(經wsemi之getDiag，憑證樣式遮罩為'***'；不認識之裸字串密碼與token不在保證內)；未給funLog時預設console.error(label, safe)，opt.logDetail為true時改為console.error(label, detail)；②error監聽器同步拋錯時之通報(由wsemi之evEmit攔截後經getDiag輸出，行程不崩潰)——label為固定標籤'[wsemi w-serv-hapi] listener threw'，safe為{ errType, errCode }(監聽器所拋錯誤之類別與代碼，不含拋出值)，detail為{ event, err }(err為監聽器之拋出值，憑證樣式遮罩為'***')，輸出規則同①：預設console.error(label, safe)，opt.logDetail為true時改為console.error(label, detail)，給予funLog時只交給它；③未給verifyConn時之提示(全文見opt.verifyConn)——safe為{ fn: 'w-serv-hapi', reason: 'noVerifyConn' }，無detail，未給funLog時以console.warn輸出，不受logDetail、debug與useShowLog影響。有error監聽者而其未拋錯時照常派發，不寫console亦不呼叫funLog(交給監聽器之值不經本套件遮罩，apis之錯誤則為w-serv-gate遮罩後之複本)。opt.useShowLog之基本資訊行不屬診斷輸出，不經funLog，預設null
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，格式為(e)=>{}，供測試與診斷以事件(而非等待毫秒)同步，轉傳w-serv-webdata，其再原樣轉交所包之w-serv-broadcast伺服端之opt.onTrace。事件種類(alive、prune、emit、deliver、report、stop)與欄位、時機及回調之契約(同步呼叫、e為凍結物件、拋錯與回傳之rejection皆忽略)以w-serv-webdata與w-serv-broadcast之JSDoc為準，本套件不增減事件；w-sync-webdata之onTrace不轉交(同w-serv-webdata)。給了而非函數者視為未給，取預設，opt.debug為true時提示，預設null
 * @param {Boolean} [opt.useShowLog=true] 輸入是否使用console.log顯示基本資訊布林值，給了而非布林值者取預設，opt.debug為true時提示，預設true
 * @param {Boolean} [opt.debug=false] 輸入是否提示給錯之選項，須恰為true才生效。為true時，port、apis、checkTimeoutMs、useShowLog、genTag、onTrace、logDetail、funLog給了而型別不對或讀取拋錯、致取預設者各提示一則(同一鍵每行程只提示一次；apis讀取拋錯者不取預設而拋錯，見opt.apis)，全文如'[w-serv-hapi WServHapiServer] invalid opt.genTag: must be a function, using default the built-in random tag generator'，不含傳入之值；有給有效之opt.funLog時只交給它(全文, { fn, reason, key })，否則以console.warn輸出。並交給w-serv-webdata與w-conver-hapi，由其提示各自讀取之選項。未知之鍵(例如拼錯鍵名)不提示，預設false
 * @returns {Object} 回傳事件物件，可監聽error事件，涵蓋啟動失敗與執行期錯誤(含w-conver-hapi、w-serv-webdata、w-serv-broadcast、w-sync-webdata經本套件轉送者)，內容依來源層而異(hapi之Error、apis路由之Error〔遮罩後之複本〕、w-conver-hapi與apis之verifyConn之訊息字串、w-serv-webdata與w-serv-broadcast、w-sync-webdata之{msg,err})；建構期間發生者於建構子回傳後才發出，故須於new之後立即監聽；未監聽error時改以console.error輸出(前綴[w-serv-hapi])，預設只輸出固定標籤與錯誤類別、代碼之安全摘要，不含錯誤訊息文字與資料值，細節由opt.logDetail或opt.funLog取得(見opt.funLog)；error監聽器之同步拋錯不會使行程崩潰(改以console.error輸出固定標籤'[wsemi w-serv-hapi] listener threw'與錯誤類別、代碼之安全摘要，不含拋出值；opt.logDetail為true時改輸出遮罩後之細節，給予opt.funLog時只交給它而不寫console，見opt.funLog)，亦不影響ready與stop之結果。設定錯誤(例如useDbOrm=true而未給authorizeExec、useInert有給但非布林值、apis之路由缺gate)於建構時同步拋出(w-serv-webdata之設定錯誤拋出時，pathUploadTemp資料夾可能已由w-conver-hapi建立)。另提供：ready函數，回傳promise，伺服器啟動成功時resolve為hapi伺服器實體，啟動失敗(例如埠被占用、apis路由衝突)時以原錯誤reject；stop函數，回傳promise，等待啟動結束後依序釋放下游於同一事件物件上所建立之資源(w-serv-broadcast之輪詢計時器與在線偵測；資料同步：移除掛於kpOrm之change監聽、取消待推播之時間戳並將尚未落檔者寫入檔案，落檔失敗時發出error事件)再停止伺服器，恆resolve，失敗時發出error事件。停止時不再接受新連線，閒置之連線立即關閉，仍有請求進行中之連線最多等待5秒後中斷；等待中之切片回應(見opt.delayForSlice)立即送出，不再啟動新合併，並等候進行中之合併結束，與連線共用同一5秒之時限，逾時者發出一則error事件即完成，合併不中斷；stop不等也不中止應用端之處理(operOrm、kpFunExt、apis之處理函數等)：連線已中斷者(例如前端已停止而中止其請求)stop即完成，其處理仍續行並照常寫入副作用，Node行程待其完成才結束；前端未中止之請求(例如使用端之$fapi呼叫)於連線被中斷時失敗並依其重試設定重試，故宜先停止前端再停止伺服器。停止為終態：其後ready仍回傳原結果，再呼叫stop回傳同一promise而不再停止，請勿以getServer所得實體重新start(下游已釋放，只剩半個服務)。停止時w-serv-broadcast對已進入之前端補發之clientLeave與clientChange於其後約1ms才送達，可能晚於stop之promise；前端停止而伺服器繼續服務時，w-serv-broadcast約10秒(其在線逾時)後才判定該前端離線並發出clientLeave。同一行程內多個實例須給不同之fpTableTags與pathUploadTemp。本套件不註冊process之unhandledRejection、uncaughtException與uncaughtExceptionMonitor監聽，全域錯誤政策由使用端自行決定；getServer函數，回傳promise，resolve為hapi伺服器實體(不保證已啟動，確認啟動請用ready)，其stop、start請勿自行呼叫(並發時本物件之stop會於hapi停止前即resolve)，停止請一律用本物件之stop；getInstWConverServer函數，回傳promise，resolve為經w-serv-webdata擴充後之通訊實體，可於其上註冊upload監聽以受理切片上傳、註冊download監聽以提供下載，useDbOrm為true時可呼叫其addTables於執行中加入資料表(見README〈Adding tables at run time〉)；其上另有w-conver-hapi所掛之stop，呼叫會直接停止本伺服器而不釋放下游資源，停止請一律用本物件之stop
 * @example
 *
 * import fs from 'fs'
 * import _ from 'lodash-es'
 * // import WOrm from 'w-orm-mongodb/src/WOrmMongodb.mjs' //自行選擇引用ORM
 * import WOrm from 'w-orm-lowdb/src/WOrmLowdb.mjs' //自行選擇引用ORM
 * import WServHapiServer from './src/WServHapiServer.mjs'
 *
 * async function run() {
 *
 *     //預先刪除w-orm-lowdb資料庫
 *     try {
 *         fs.unlinkSync('./db.json')
 *     }
 *     catch (err) {}
 *
 *     //optWOrm
 *     let optWOrm = {
 *         // url: 'mongodb://username:password@127.0.0.1:27017',
 *         // db: 'servhapi',
 *         url: './db.json',
 *         db: 'servhapi',
 *         cl: '',
 *     }
 *
 *     //tableNamesExec, tableNamesSync
 *     let tableNamesExec = ['tabA', 'tabB']
 *     let tableNamesSync = ['tabA']
 *
 *     //kpOrm
 *     let kpOrm = {}
 *     for (let k in tableNamesExec) {
 *         let v = tableNamesExec[k]
 *         let opt = { ...optWOrm, cl: v }
 *         let wo = new WOrm(opt)
 *         kpOrm[v] = wo
 *     }
 *
 *     async function saveData(cl, r) {
 *
 *         //w
 *         let w = kpOrm[cl] //一定要由woItems操作, 否則傳woItems進去WServHapiServer會無法收到change事件
 *
 *         //save
 *         await w.save(r) //autoInsert: false
 *             .then(function(msg) {
 *                 console.log('save then', cl, msg)
 *             })
 *             .catch(function(msg) {
 *                 console.log('save catch', cl, msg)
 *             })
 *
 *     }
 *
 *     let r
 *     r = [
 *         {
 *             id: 'id-tabA-peter',
 *             name: 'peter',
 *             value: 123,
 *         },
 *         {
 *             id: 'id-tabA-rosemary',
 *             name: 'rosemary',
 *             value: 123.456,
 *         },
 *         {
 *             id: 'id-tabA-kettle',
 *             name: 'kettle',
 *             value: 456,
 *         },
 *     ]
 *     await saveData('tabA', r)
 *     r = [
 *         {
 *             id: 'id-tabB-peter',
 *             name: 'peter',
 *             value: 123,
 *         },
 *         {
 *             id: 'id-tabB-rosemary',
 *             name: 'rosemary',
 *             value: 123.456,
 *         },
 *     ]
 *     await saveData('tabB', r)
 *
 *     let ntv = 0
 *     let genValue = () => {
 *         ntv++
 *         return `value-${ntv}`
 *     }
 *
 *     let n = 0
 *     let tn = setInterval(() => {
 *         n++
 *         console.log('update tabA', n)
 *         r = {
 *             id: 'id-tabA-peter',
 *             name: 'peter',
 *             value: genValue(),
 *         }
 *         saveData('tabA', r)
 *         if (n >= 5) {
 *             clearInterval(tn)
 *         }
 *     }, 3000)
 *
 *     let procCommon = async (userId, tableName, methodName, input) => {
 *         // console.log('procCommon call', tableName, methodName, input)
 *         let r = await kpOrm[tableName][methodName](input)
 *         // console.log('procCommon result', r)
 *         return r
 *     }
 *
 *     let uploadFile = async (userId, { name, u8a }) => {
 *         console.log('uploadFile', userId, name, _.size(u8a))
 *         // fs.writeFileSync(name, Buffer.from(u8a))
 *         console.log('uploadFile writeFileSync finish')
 *         return 'finish'
 *     }
 *
 *     let add = async (userId, { pa, pb }) => {
 *         // console.log('add', userId, pa, pb)
 *         return `result: pa+pb=${pa + pb}`
 *     }
 *
 *     let ntg = 0
 *     let genTag = () => {
 *         ntg++
 *         return `tag-${ntg}`
 *     }
 *
 *     //WServHapiServer
 *     let wsrv = new WServHapiServer({
 *         port: 8080,
 *         apis: [ //額外之hapi路由, 每條須以gate寫明由誰驗證
 *             {
 *                 method: 'GET',
 *                 path: '/health',
 *                 gate: 'public', //本套件不驗證
 *                 handler: () => ({ status: 'ok' }),
 *             },
 *             {
 *                 method: 'GET',
 *                 path: '/version',
 *                 gate: 'login', //須先通過verifyConn
 *                 handler: () => ({ version: '1.0.0' }),
 *             },
 *         ],
 *         verifyConn: ({ apiType, authorization, query, headers, req }) => {
 *             console.log('verifyConn', `apiType[${apiType}]`, `authorization[${authorization}]`)
 *             return true
 *         },
 *         getUserIdByToken: async (token) => { //可使用async或sync函數
 *             return 'id-for-admin'
 *         },
 *         useDbOrm: true, //開啟資料通道, 此時operOrm、tableNamesExec、authorizeExec為必填
 *         kpOrm,
 *         operOrm: procCommon, //procCommon的輸入為: userId, tableName, methodName, input
 *         authorizeExec: async ({ userId, tableName, methodName, input }) => { //可使用async或sync函數, 預設拒絕, 回傳嚴格等於true才放行
 *             if (userId !== 'id-for-admin') {
 *                 return false //取不到使用者時userId為空字串, 一律拒絕
 *             }
 *             if (tableName === 'tabB' && methodName !== 'select') {
 *                 return false //tabB僅供讀取
 *             }
 *             return true
 *         },
 *         tableNamesExec,
 *         methodsExec: ['select', 'insert', 'save', 'del'],
 *         tableNamesSync,
 *         kpFunExt: { //接收參數第1個為userId, 之後才是前端給予參數
 *             uploadFile,
 *             add,
 *             //...
 *         },
 *         // fpTableTags: 'tableTags-serv-hapi.json',
 *         genTag,
 *     })
 *
 *     wsrv.on('error', (err) => {
 *         console.log(err)
 *     })
 *
 *     //停止: 宜先停止前端(其clearBroadcast與clearSync), 再停止伺服器; stop恆resolve, 停止為終態
 *     // await wsrv.stop()
 *
 * }
 * run()
 *
 * // save then tabA [
 * //   { n: 1, nInserted: 1, ok: 1 },
 * //   { n: 1, nInserted: 1, ok: 1 },
 * //   { n: 1, nInserted: 1, ok: 1 }
 * // ]
 * // save then tabB [ { n: 1, nInserted: 1, ok: 1 }, { n: 1, nInserted: 1, ok: 1 } ]
 * // Server running at: http://DESKTOP-6R7USAO:8080
 * // Server[port:8080]: now clients: 1
 * // uploadFile id-for-admin zdata.b1 3
 * // uploadFile writeFileSync finish
 * // update tabA 1
 * // save then tabA [ { n: 1, nModified: 1, ok: 1 } ]
 * // update tabA 2
 * // save then tabA [ { n: 1, nModified: 1, ok: 1 } ]
 * // update tabA 3
 * // save then tabA [ { n: 1, nModified: 1, ok: 1 } ]
 * // update tabA 4
 * // save then tabA [ { n: 1, nModified: 1, ok: 1 } ]
 * // update tabA 5
 * // save then tabA [ { n: 1, nModified: 1, ok: 1 } ]
 *
 */
function WServHapiServer(opt = {}) {
    let ev = evem()

    //rd, 選項讀取器(wsemi之getOptReader): 每鍵只於建構時讀一次, 不得另以lodash之get或展開opt取值(規則帳本R17)
    //assertOpt使opt給了而非一般物件者(字串、陣列、類別實例等)於此拋錯; 原以get讀取時該類值之各鍵皆成未給, 使用端以為有設定而實際以全部預設值啟動
    //removed: 舊名fnTableTags已移除, 給了即拋錯並指出新名; 原靜默改用舊名之相容寫法不再保留
    let rd = getOptReader('w-serv-hapi WServHapiServer', opt, { keys: KEYS, removed: { fnTableTags: 'opt.fpTableTags' } }).assertOpt()

    //optConver, 只供w-conver-hapi使用者: 內容由其單一擁有而不檢查(R1), 只要求讀得到; 讀取拋錯者不可當成未給, 否則maxSizeUpload會變成不限
    let optConver = Object.fromEntries(KEYS_CONVER.map((k) => {
        return [k, rd.strict(k, undefined, () => true, 'a readable value')]
    }))

    //port, 無效者取預設: 其預設即套件之固定埠, 無曝露之虞(R5)
    let port = rd.int('port', 8080, { use: 'port' }, 'an integer from 1 to 65535')

    //corsOrigins、useInert、pathStaticFiles、verifyConn, 曝露與存取控制之選項(R9): 未給取預設, 有給而無效時建構即同步拋錯, 不得退回預設
    //why: useInert與pathStaticFiles之預設即公開資料夾, corsOrigins之預設即允許http://localhost, verifyConn之預設即全部放行; 無效而靜默改用預設時, 使用端以為已關閉或已驗證而實際沒有, 且無任何訊號
    //檢核須早於Hapi與w-conver-hapi之建構, 使拋錯時不留任何資源(w-conver-hapi建構時即建立pathUploadTemp)

    //corsOrigins, 供本套件自建之Hapi伺服器設定cors, 預設刻意與w-conver-hapi之預設['*']不同
    //值之語意比照w-conver-hapi: false、''、[](含只有空字串者)代表停用跨域; 單一字串視為只含該網域之陣列; 陣列剔除空字串後交hapi判定, hapi不接受者('*'與其他網域並存)由其於建構Hapi伺服器時同步拋錯
    //元素須為字串, 於此檢查並指出第幾項: 空位會被filter略過而使用端不知少了一項, 其他型別則由hapi拋出JavaScript自身之TypeError
    let corsOrigins = rd.strict('corsOrigins', ['http://localhost'], (v) => {
        return v === false || isstr(v) || isarr(v)
    }, 'false, a string or an array')
    if (corsOrigins === false) {
        corsOrigins = []
    }
    if (isstr(corsOrigins)) {
        corsOrigins = [corsOrigins]
    }
    try {
        corsOrigins = Array.from(corsOrigins)
    }
    catch (err) { //讀取拋錯之元素, 不轉出使用端之原文
        throw new Error('invalid opt.corsOrigins: must be a readable array')
    }
    let iBad = corsOrigins.findIndex((v) => {
        return !isstr(v)
    })
    if (iBad >= 0) {
        throw new Error(`invalid opt.corsOrigins[${iBad}]: must be a string`)
    }
    corsOrigins = corsOrigins.filter((v) => {
        return v !== ''
    })

    //useInert
    let useInert = rd.strict('useInert', true, isbol, 'a boolean')

    //pathStaticFiles, 不論useInert皆檢核
    let pathStaticFiles = rd.strict('pathStaticFiles', 'dist', isestr, 'a non-empty string')

    //verifyConn, null代表未給: 照舊全部放行, 於建構完成時提示一則(見下)
    let verifyConn = rd.strict('verifyConn', null, isCallbackFun, 'a function')

    //apis, 讀取拋錯者拒絕(同其內各鍵, 見snapApis), 給了而非陣列者取[]; 其元素由w-serv-gate檢查(R18), 檢查與註冊皆用建構當下之副本
    //rd.strict只用於判定是否讀得到, 其與rd共用同一次讀取之結果
    rd.strict('apis', undefined, () => true, 'a readable value')
    let apis = snapApis(rd('apis', [], isarr, 'an array', '[]'))

    //checkTimeoutMs, 同一個值交三個下層(w-conver-hapi之verifyConn、w-serv-gate之verify、w-serv-webdata之getUserIdByToken與authorizeExec), 不由各下層自行讀取
    let checkTimeoutMs = rd.int('checkTimeoutMs', 10000, { use: 'timer', min: 1 }, 'an integer from 1 to 2147483647')

    //genTag, onTrace, 交給w-serv-webdata者為已定之值: 給錯者視為未給, 由本套件提示; genTag未給時交null, 由w-serv-webdata用其內建產生器
    let genTag = rd('genTag', null, isCallbackFun, 'a function', 'the built-in random tag generator')
    let onTrace = rd('onTrace', null, isCallbackFun, 'a function', 'none')

    //useShowLog
    let useShowLog = rd('useShowLog', true, isbol, 'a boolean', 'true')

    //logDetail, funLog, 診斷輸出之選項, 本套件與各下層同用已讀之值
    let logDetail = rd('logDetail', false, isbol, 'a boolean', 'false')
    let funLog = rd('funLog', null, isfun, 'a function', 'none')

    //optWebdata, 其餘選項整包轉交w-serv-webdata, 使其新增之選項無須本套件逐項列舉(本套件曾因逐項列舉而漏轉authorizeExec); 預設與檢核由其單一擁有
    //不可展開rd.rest之結果: 讀取拋錯之鍵在其上為會拋錯之存取器, 展開即於此拋出, 與w-serv-webdata讀到時才拒絕之通道不同
    let optWebdata = Object.assign(rd.rest([...KEYS, 'debug']), { debug: rd.debug, logDetail, funLog, genTag, onTrace, checkTimeoutMs })

    //emitError, 建構期間之error先暫存, 待建構子回傳後才依序轉出
    //why: 建構期間下游可能同步emit error, 此時使用端尚未能監聽, 而evem為eventemitter3, 無監聽之error不拋亦不保留而直接遺失; 比照w-conver-hapi之evEmitDelay
    //經wsemi之evEmit發出, 使用端error監聽器之同步拋錯由其攔截(改以console.error輸出): 轉出位於計時器、啟動失敗之catch與stop之內, 直接emit時其拋錯即成uncaughtException或未處理之rejection而使行程崩潰, stop亦不再恆resolve
    //無error監聽者時改以console.error輸出(規則帳本R11), 一律經wsemi之getDiag之出口diag(R16; 診斷輸出與遮罩由wsemi單一擁有, 本套件不另寫遮罩)
    //why: 本套件常駐之轉送監聽(instWConverServer.on('error'))使下層判定有人在聽, 不再走其無監聽者即console.error之處置, 外層無人聽時即遺失而使下層本會印出之錯誤靜默
    //why 預設只輸出安全摘要: err含下層送來者(w-conver-hapi之訊息字串、w-serv-broadcast與w-sync-webdata之{msg,err}等)與使用端函數之拒絕值(getUserIdByToken等), 可能夾帶使用者識別與使用端自填之值, 其不含憑證樣式者遮罩不會處理, 原樣印出會寫入使用端日誌;
    //故預設只輸出固定標籤'[w-serv-hapi] error'與{ from(固定詞彙之來源別), errType(錯誤類別), errCode(白名單內之錯誤代碼) }, opt.logDetail為true時輸出遮罩憑證後之細節, opt.funLog給予時只交給它(同w-serv-webdata之診斷輸出, 規則見getDiag)
    //本套件不持有靜態秘密(token屬使用端函數與w-serv-webdata所記住者), 故不給秘密清單, 只套通用憑證樣式(網址帳密、password=、token=、Authorization、Bearer等); nested: ['err']使w-serv-broadcast與w-sync-webdata之{msg,err}亦取得其err之代碼
    //交給使用端error監聽器之值不另遮罩(轉送端不改下游之值, 下游對自己交出之值負責; apis路由之錯誤為w-serv-gate遮罩後之複本), 有監聽者時亦不寫console與不呼叫funLog
    let diag = getDiag({ logDetail, funLog }, { safeKeys: ['from', 'fn', 'reason'], nested: ['err'] })
    //optEmit, evEmit攔截使用端error監聽器之同步拋錯後, 通報(其診斷輸出)亦屬本套件之診斷輸出, 故logDetail、funLog與上同源一併交給evEmit, 由其經getDiag輸出:
    //預設只輸出固定標籤'[wsemi w-serv-hapi] listener threw'與{ errType, errCode }(不含拋出值), logDetail為true時輸出遮罩後細節, funLog給予時只交給它而不寫console
    //why: 只給tag時evEmit不知使用端之選項, 通報恆走console而不受logDetail、funLog控制, 與「本套件之診斷輸出依此二選項」之契約不一致(給funLog者仍會在stderr見到通報)
    let optEmit = { tag: 'w-serv-hapi', logDetail, funLog }
    let constructing = true
    let errsPending = []
    let emitError = (err, from) => {
        if (constructing) {
            errsPending.push({ err, from })
            return
        }
        if (ev.listenerCount('error') === 0) {
            diag('[w-serv-hapi] error', { from, ...diag.brief(err) }, () => err, 'error')
            return
        }
        evEmit(ev, 'error', [err], optEmit)
    }

    //cors, corsOrigins為空(停用跨域)時給予false, hapi即不回應CORS標頭
    let cors = false
    if (corsOrigins.length > 0) {
        cors = {
            origin: corsOrigins, //Access-Control-Allow-Origin
            credentials: false, //Access-Control-Allow-Credentials
            //additionalExposedHeaders, w-conver-hapi之回應協定除本體外另靠此四個標頭傳成敗(Return-Type/Return-Msg)、可否重試(Return-Retryable)與檔名(Content-Disposition),
            //瀏覽器對跨來源回應只讓JS讀Access-Control-Expose-Headers列出者, 未列則client讀到空字串而使download整條失效;
            //本套件以serverHapi將此伺服器交予WConverhpServer, 依其契約須由外部提供者自行設定, 用additional以保留hapi預設兩項
            additionalExposedHeaders: ['Return-Type', 'Return-Msg', 'Return-Retryable', 'Content-Disposition'],
        }
    }

    //server, Hapi.Server於同步段建構, 非法之伺服器選項由hapi同步拋出
    let server = new Hapi.Server({
        port,
        routes: {
            timeout: {
                server: false, //關閉伺服器超時
                socket: false, //關閉socket超時
            },
            cors,
        },
    })

    //checkApis, 以只檢查不註冊之伺服器先檢查apis之路由定義(R18), 使定義錯誤於建構時同步拋出而不留資源(早於w-conver-hapi建立pathUploadTemp)
    //why 分兩次: apis可用inert之handler: { directory }, 須待register(Inert)完成才能註冊(見start); 錯誤若留到啟動時才出現, 主控台預設只有{ from: 'start', errType: 'Error' }而看不出是哪一條
    //兩次皆由w-serv-gate檢查, 本套件不自寫檢查亦不改動使用端之物件; 伺服器之cors設定與正式者相同, 使w-serv-gate兩次組成路由時所讀之設定一致
    let gateDry = createServGate({ usePublic: true, funLog: () => {} })
    gateDry.attach(Object.assign(new Hapi.Server({ routes: { cors } }), { route: () => {} }), { external: true })
    gateDry.route(apis)

    //instWConverServer, WConverhpServer於外部serverHapi模式下為全同步建構(同步掛路由, 不register Inert, 不start)
    //corsOrigins不轉傳: w-conver-hapi只於自建伺服器時使用之, serverHapi模式下為死傳
    //verifyConn未給時交() => true, 使w-conver-hapi不另提示, 全程只有本套件之一則
    let instWConverServer = new WConverhpServer({
        serverHapi: server,
        ...optConver,
        verifyConn: verifyConn === null ? () => true : verifyConn,
        checkTimeoutMs,
        logDetail,
        funLog,
        debug: rd.debug,
    })

    //stopConver, w-conver-hapi之stop, 於建構當下即留下: 其停止hapi伺服器並收尾上傳之背景工作(R4), 不受其後各層於同一物件上之擴充影響
    let stopConver = instWConverServer.stop

    //onGateLog, w-serv-gate之紀錄出口: 屬伺服器端之問題者轉為本套件之error事件, 使apis與通訊路由由同一個出口告知
    //verifyConn拋錯、reject或逾時者之訊息同w-conver-hapi(只有apiType不同); verifyConn正常回傳而不是true者、4xx與外部模式之警告不發事件亦不輸出, 與通訊路由相同
    //以reason而非只以kind判定: 處理函數自己拋出401之Boom時kind相同而reason為'thrown', 不屬verifyConn之錯誤; 三個reason為w-serv-gate之固定文字, 由test/api-gate.test.mjs守住
    let onGateLog = (label, safe, detail) => {
        let { kind, reason, status } = safe
        if (kind === 'unauthorized' && /^(verify threw|verify is not finished in time|the gate threw)$/.test(reason)) {
            emitError(`verifyConn error for apiType[apis]: ${getErrorMessage(detail)}`, 'verifyConn')
        }
        else if (status >= 500 || kind === 'sendFailed') {
            emitError(detail === undefined ? new Error(reason) : detail, 'route')
        }
    }

    //gate, apis之關卡: 驗證先於讀本體、檢查函數之時限、固定之失敗回覆皆由w-serv-gate供給, 本套件不另寫(R18)
    //採外部模式: 自建模式要求全部路由皆經其註冊, 使用端經getServer()自加之路由會使伺服器不能啟動
    //verifyConn之輸入須與w-conver-hapi之通訊路由相同(五個鍵與次序; 沒有查詢字串時query為'', 沒有標頭時authorization為''), 使用端之同一個函數才能用於兩者
    let gate = createServGate({
        verify: ({ req }) => {
            if (verifyConn === null) {
                return true
            }
            let { headers, query } = req
            let { authorization = '' } = headers
            return verifyConn({ apiType: 'apis', authorization, query: iseobj(query) ? query : '', headers, req })
        },
        checkTimeoutMs,
        tag: 'w-serv-hapi',
        funLog: onGateLog,
    })
    gate.attach(server, { external: true })

    //error, 須先於w-serv-webdata之建構掛上; w-serv-webdata、w-serv-broadcast、w-sync-webdata皆於同一事件物件上擴充, 故掛一次即涵蓋各層之error
    //停止失敗由w-conver-hapi以固定前綴之文字告知, 轉回Error並標來源stop, 使停止失敗之事件不論發生於何層皆為同一形狀(R4); 自本套件之stop起適用, 其完成後亦同(停止後之同前綴文字只會來自該次停止)
    let stopping = false
    instWConverServer.on('error', (err) => {
        if (stopping && isstr(err) && err.startsWith(PRE_STOP_ERROR)) {
            emitError(new Error(err.slice(PRE_STOP_ERROR.length)), 'stop')
            return
        }
        emitError(err, 'downstream')
    })

    //clientChange, 由w-serv-broadcast於同一事件物件派發(w-conver-hapi本身僅派發execute、upload、download、handler、error)
    instWConverServer.on('clientChange', function(num) {
        if (useShowLog) {
            console.log(`Server[port:${port}]: now clients: ${num}`)
        }
    })

    //clearDownstream, 釋放下游於同一事件物件上所建立之資源, 皆可重複呼叫:
    //clearBroadcast清除w-serv-broadcast之輪詢計時器(其於w-serv-webdata建構時即啟動); clearSync釋放資料同步: w-serv-webdata(1.1.10起)以同名包裝, 先移除其掛於kpOrm之change監聽, 再呼叫w-sync-webdata之clearSync取消待推播並將未落檔之時間戳寫入
    //clearSync一律經w-serv-webdata所建構之同一事件物件呼叫(與w-sync-webdata主責agent確認之路徑); 名稱不可為stop, 因w-conver-hapi已於同一物件掛stop
    //下游之清理失敗以error事件轉出, 不中斷其餘清理, 使stop恆resolve
    let clearDownstream = () => {
        for (let name of ['clearBroadcast', 'clearSync']) {
            if (isfun(instWConverServer[name])) {
                try {
                    instWConverServer[name]()
                }
                catch (err) {
                    emitError(err, 'clear')
                }
            }
        }
    }

    //WServWebdataServer, 同步建構: 設定錯誤(例如useDbOrm為true而缺authorizeExec)由w-serv-webdata同步拋出, 直接傳給使用端
    //why 同步: 原於async流程內建構, 其拋錯被轉為error事件且伺服器不啟動, 使用端只見程序存活而伺服器未起
    //拋錯前之計時器清理由w-serv-webdata負責(1.1.8起於拋錯前停止廣播計時器), 本套件不重複處理
    instWConverServer = new WServWebdataServer(instWConverServer, optWebdata)

    //未給verifyConn之提示, 建構全部成功後才輸出恰一則(建構拋錯者0則), 不受useShowLog、debug影響; 刻意公開者給() => true即不提示
    //why: 鍵名拼錯時亦為未給而全部放行, 沒有提示即無從得知
    if (verifyConn === null) {
        diag('[w-serv-hapi] no verification is set, anyone who can connect can use this service; set opt.verifyConn to require it', { fn: 'w-serv-hapi', reason: 'noVerifyConn' }, undefined, 'warn')
    }

    //不註冊process之unhandledRejection與uncaughtException監聽
    //why: 函式庫於宿主程序註冊此二監聽, 會把整個程序之未捕捉錯誤改成只印log不終止, 等於劫持使用端之全域錯誤語意(同w-package-tools之worker樣板所定);
    //原於每次建構各註冊一組, 建構失敗亦累增, 且前一實例之監聽會吞掉後一實例建構時之同步拋錯. 全域錯誤政策由使用端自行決定

    //pmFlush, 建構子回傳後才轉出建構期間暫存之error
    //先resolve: 即使使用端之error監聽拋錯, 啟動亦不因此懸置; 其後之同步轉出仍先於start之接續執行
    let pmFlush = new Promise((resolve) => {
        setTimeout(() => {
            constructing = false
            resolve()
            let errs = errsPending
            errsPending = []
            for (let v of errs) {
                emitError(v.err, v.from)
            }
        }, 1)
    })

    //refuseMiss, 帶本體而未命中任何路由之請求, 於收取本體之前即回覆與hapi相同之404(路徑含無法解碼之跳脫碼者400), 其後hapi對本體未收完者關閉連線(R19)
    //why: hapi對未命中者先收下並丟棄整個本體才回覆, 而此類請求不經verifyConn亦不受本體大小之限制; w-conver-hapi之同一作法只用於其自建之伺服器, w-serv-gate之外部模式不管別人之路由, 故由本套件處置
    //只處置帶本體者: 不帶本體者照舊由hapi回覆, 使用端於onPreResponse改寫Boom之404者不受影響
    //請求目標不以/起首者(含不含路徑者)放行, 由w-conver-hapi與hapi回400, 皆不收本體
    let refuseMiss = (req, h) => {
        let hasBody = 'transfer-encoding' in req.headers || /[1-9]/.test(req.headers['content-length'])
        if (!hasBody || !req.path.startsWith('/')) {
            return h.continue
        }
        let code = 404
        try {
            let route = server.match(req.method, req.path, req.info.hostname)
            if (route !== null && route.method !== '_special') { //_special為hapi內建之跨域預檢路由: 預檢不帶本體, 帶本體者視為未命中
                return h.continue
            }
        }
        catch (err) { //路徑含無法解碼之跳脫碼
            code = 400
        }
        let error = code === 404 ? 'Not Found' : 'Bad Request'
        return h.response({ statusCode: code, error, message: error }).code(code).takeover()
    }

    //pathStatic, 靜態路由取檔之資料夾(@hapi/inert之directory.path函數): 所指為上傳暫存夾或其內者沒有資料夾可取, 回應即與檔案不存在者相同(R25)
    //資料夾之網址(根網址或以/結尾)由inert改送其index.html, 故一併判定; 檔案路徑之組法同inert
    let isInUploadTemp = genIsInUploadTemp(optConver.pathUploadTemp)
    let pathStatic = (req) => {
        let { file: name = '' } = req.params
        let fdStatic = path.resolve(pathStaticFiles)
        let names = name === '' || name.endsWith('/') ? [name, `${name}index.html`] : [name]
        let hit = names.some((v) => {
            return isInUploadTemp(fdStatic, path.join(fdStatic, v))
        })
        return hit ? [] : `${pathStaticFiles}/`
    }

    //start, 非同步段: register Inert須await, 而含inert handler(directory)之路由須於其後才能掛, 故靜態路由與apis一併於此
    let started = false
    let start = async () => {

        //等建構期間之error轉出後才啟動, 使ready之結果必晚於建構期之error
        //why: listen可能於轉出計時器到期前即完成, 致使用端await ready後尚未收到建構期之error
        await pmFlush

        //inert, 自建之靜態路由與apis內以directory、file為處理函數者皆須之; once使使用端已自行載入者不重複載入
        if (useInert || apis.some(isInertRoute)) {
            await server.register(Inert, { once: true })
        }

        //靜態檔, 由本套件直接註冊而不經關卡(公開, 見opt.useInert)
        if (useInert) {
            server.route({
                method: 'GET',
                path: '/{file*}',
                handler: {
                    directory: {
                        path: pathStatic
                    }
                },
            })
        }

        //apis, 經關卡註冊; 與w-conver-hapi已掛之通訊路由衝突、路徑不合等由hapi於此拋錯
        gate.route(apis)

        //refuseMiss, 於啟動前才掛, 使用端於建構後立即經getServer()註冊之onRequest(如改寫網址)先於此執行
        server.ext('onRequest', refuseMiss)

        //start
        await server.start()
        started = true
        if (useShowLog) {
            console.log(`Server running at: ${server.info.uri}`)
        }

        return server
    }
    let pmStart = start()
    pmStart.catch((err) => {
        clearDownstream() //啟動失敗則不再服務, 釋放下游資源使行程可自行結束
        emitError(err, 'start')
    })

    //ready, 伺服器啟動成功時resolve為hapi伺服器實體, 失敗時以原錯誤reject
    //why: hapi於listen之前即設定info.started且失敗時不歸零, 無法以其判定是否已啟動
    let ready = () => {
        return pmStart
    }

    //stop, 等啟動結束(成功或失敗)後才停, 恆resolve, 失敗以error事件通知
    //why 須等啟動結束: hapi於啟動階段拒絕stop, 而伺服器其後照樣起來並持續服務
    //why 經stopConver而非server.stop: 上傳之切片回應延遲與合併為連線以外之背景工作, 只停hapi者其仍續行, stop完成後暫存夾仍被寫入
    //stopConver恆resolve, 失敗(含合併逾時限)以error事件告知一則, 由上方之監聽轉出
    let pmStop = null
    let stop = () => {
        if (pmStop !== null) {
            return pmStop
        }
        pmStop = (async () => {
            await pmStart.catch(() => {})
            clearDownstream()
            if (started) {
                stopping = true
                await stopConver()
            }
        })()
        return pmStop
    }

    //getServer, 回傳hapi伺服器實體, 不保證已啟動(確認啟動請用ready)
    let getServer = async () => {
        return server
    }

    //getInstWConverServer, 回傳經w-serv-webdata擴充後之通訊實體
    let getInstWConverServer = async () => {
        return instWConverServer
    }

    //save
    ev.ready = ready
    ev.stop = stop
    ev.getServer = getServer
    ev.getInstWConverServer = getInstWConverServer

    return ev
}


export default WServHapiServer
