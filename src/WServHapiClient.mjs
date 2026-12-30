import getOptReader from 'wsemi/src/getOptReader.mjs'
import isCallbackFun from 'wsemi/src/isCallbackFun.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import evEmit from 'wsemi/src/evEmit.mjs'
import getDiag from 'wsemi/src/getDiag.mjs'
import WConverhpClient from 'w-conver-hapi/src/WConverhpClient.mjs'
import WServWebdataClient from 'w-serv-webdata/src/WServWebdataClient.mjs'


//KEYS, 由本套件讀取之選項(讀後交給下層者亦在內), 其餘之鍵(含debug以外之未知鍵)經rd.rest整包轉交w-serv-webdata
let KEYS = ['url', 'apiName', 'useWaitToken', 'getToken', 'tokenTimeoutMs', 'tokenType', 'sizeSlice', 'timeout', 'retryMain', 'retryUpload', 'retryDownload', 'getServerMethods', 'recvData', 'getRefreshState', 'getRefreshTable', 'getBeforeUpdateTableTags', 'getAfterUpdateTableTags', 'useShowLog', 'onTrace', 'logDetail', 'funLog']

//KEYS_CONVER, 其中只供w-conver-hapi使用而原樣轉交者
let KEYS_CONVER = ['url', 'apiName', 'tokenType', 'sizeSlice', 'timeout', 'retryMain', 'retryUpload', 'retryDownload']


/**
 * Hapi瀏覽器端之資料控制與同步器
 *
 * @class
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件，給了類別實例、陣列、字串、函數等時拋錯('invalid opt: must be a readable object')，各選項只於建構時讀取一次，其後改動opt不影響，預設{}
 * @param {String} [opt.url='http://localhost:8080'] 輸入伺服器接口網址字串，原樣轉傳w-conver-hapi，為服務所在之路徑，不含頁面檔名(例如index.html)。網頁與服務位於同處者可由頁面網址取得：window.location.origin + window.location.pathname.replace(/[^/]*$/, '')，路徑不以/結尾時其最後一段視為檔名。須為http:或https:之網址字串且不含查詢字串、片段、帳號與密碼，給了而無效者建構時即同步拋錯(例如'invalid opt.url: must be an http: or https: URL string without a query or fragment')，未給(undefined或null)時取預設，預設為'http://localhost:8080'
 * @param {String} [opt.apiName='api'] 輸入API名稱字串，原樣轉傳w-conver-hapi，預設'api'
 * @param {Boolean} [opt.useWaitToken=false] 輸入是否等待有token才啟動，供驗證使用者已成功登入之用。給予true時getToken為必填，未給時建構即同步拋錯('invalid opt.getToken: must be given when opt.useWaitToken is true')。建構後每100ms呼叫getToken，待其得到有效之token(非空字串或有限數字，可為以之完成之promise，見opt.getToken)才建立資料同步(開始輪詢、取得函數清單與同步表資料)，得到其他值者視為尚無token而繼續等待，不設等待上限，前一次呼叫回傳之promise未結束前不再呼叫；等待期間呼叫回傳物件之clearBroadcast或clearSync即取消等待，其後不再建立資料同步；getToken拋錯或reject時發出一則error事件(內容為其拋出值，含憑證樣式者經wsemi之getDiag之diag.err遮罩；無error監聽者時之console輸出見opt.funLog)並停止等待。非布林值視為false，opt.debug為true時提示，預設false
 * @param {Function} [opt.getToken=()=>''] 輸入取得使用者token的回調函數，可使用sync或async函數，轉交w-conver-hapi(放於請求之headers，供伺服器verifyConn驗證)與w-serv-webdata(放於數據內之固定鍵__sysToken__，供伺服器getUserIdByToken取得使用者id)。可回傳字串或有限數字(以其文字送出)，或以之完成之Promise；沒有token時回傳空字串、undefined或null，勿回傳其他型別(getUserIdByToken所得為空字串)；可等待而非Promise之物件，須以async函數或Promise.resolve()包裝後回傳。token只能含HTTP標頭可用之字元(定位、0x20至0x7E、0x80至0xFF)，含其他字元(換行、中文等)者該次請求不送出而以'invalid token from opt.getToken: must contain only characters allowed in an HTTP header'失敗，須先編碼(例如encodeURIComponent)。輪詢(w-serv-broadcast)亦於每輪輪詢前呼叫本函數並帶其值，伺服端未將[sys:polling]列於sysFuncsPublic(嚴格設定，伺服端預設則三者皆公開)時，輪詢須帶可反查出非空userId之token，否則被拒絕而不綁定。輪詢之身分與clientId綁定：首輪無token而以無身分綁定者，其後取得token即放行並改綁為該身分，其間之廣播照常取得；同一前端連線中途改以他人身分(本函數回傳他人之token)或由有token變無token會被伺服端拒絕(至舊綁定逾時約10秒為止，期間之表變更推播不補送；嚴格設定下無token者則持續被拒)，換身分(例如登出再以他人登入)請重新載入頁面或重建前端連線，不可只改本函數之回傳值。回傳Promise者，每次等候至多opt.tokenTimeoutMs(預設10秒)：為放入數據而呼叫者逾時，該輪輪詢不送出而發出error事件{ msg: '[sys:polling] error', err }，該次函數呼叫不送出而被拒絕，err與拒絕值皆為訊息'getToken timeout'之Error；為放入headers而呼叫者逾時，該次請求嘗試以'getToken timeout'失敗而發出一則error事件，並照常重試(見opt.retryMain等)。其後之重試、輪詢與呼叫皆重新呼叫本函數。useWaitToken為true時等候token期間所呼叫者沒有時限：其Promise永不結束時不建立資料同步且沒有任何通知，須由使用端自行加時限。未給(undefined或null)時取預設；有給但非函數(含async function*)時建構即同步拋錯('invalid opt.getToken: must be a function')，預設()=>''
 * @param {Integer} [opt.tokenTimeoutMs=10000] 輸入每次等候getToken所回傳Promise之時限正整數，單位ms，須在1至2147483647之內，數字字串亦可，同一個值交給w-serv-webdata與w-conver-hapi，無效時取預設，opt.debug為true時提示。適用範圍與逾時之處置見opt.getToken；只限取得token，不限函數執行之時間；同步執行中之函數無法中斷，預設10000
 * @param {String} [opt.tokenType='Bearer'] 輸入token類型字串，原樣轉傳w-conver-hapi，預設'Bearer'
 * @param {Integer} [opt.sizeSlice=1024*1024] 輸入切片上傳檔案之切片檔案大小整數，單位為Byte，原樣轉傳w-conver-hapi，須與伺服器端之sizeSlice一致，預設為1024*1024
 * @param {Integer} [opt.timeout=5*60*1000] 輸入最長等待時間整數，單位ms，原樣轉傳w-conver-hapi，預設為5*60*1000、為5分鐘
 * @param {Integer} [opt.retryMain=3] 輸入主要控制器傳輸失敗重試次數整數，原樣轉傳w-conver-hapi，0為不重試。重試會使後端函數再執行一次(回應於傳輸中遺失者，前一次可能已執行完)；不可重複執行之操作由使用端自行避免重複，或把本值設為0，預設為3
 * @param {Integer} [opt.retryUpload=10] 輸入切片上傳檔案傳輸失敗重試次數整數，原樣轉傳w-conver-hapi，預設為10
 * @param {Integer} [opt.retryDownload=2] 輸入下載檔案傳輸失敗重試次數整數，原樣轉傳w-conver-hapi，預設為2
 * @param {Function} [opt.getServerMethods=()=>{}] 輸入提供操作物件的回調函數，前後端通訊先取得可呼叫函數清單，映射完之後，後端函數都將放入物件當中，key為函數名而值為函數，並通過回調函數提供該物件。本函數只呼叫一次；伺服端其後加入資料表或重新啟動後函數較多時，新函數補入同一物件並發出事件addServerMethods({ names })，故須保留該物件本身，複製者不會得到新函數。未給(undefined或null)時取預設；有給但非函數(含async function*)時建構即同步拋錯('invalid opt.getServerMethods: must be a function')，預設()=>{}
 * @param {Function} [opt.recvData=()=>{}] 輸入取得變更表資料的回調函數。某表取資料失敗(例如同步表之表操作select被授權拒絕、傳輸失敗)時不呼叫，該表既有資料維持不變，改發出error事件(內容為{msg,err,tableName,timeTag}，err為原拒絕值)，之後再收到該表之時間戳時重抓。未給(undefined或null)時取預設；有給但非函數(含async function*)時建構即同步拋錯('invalid opt.recvData: must be a function')，預設()=>{}
 * @param {Function} [opt.getRefreshState=null] 輸入取得是否需更新狀態的回調函數，傳入參數為{needToRefresh}，給了而非函數者視為未給，取預設，opt.debug為true時提示，預設null
 * @param {Function} [opt.getRefreshTable=null] 輸入取得資料表時間戳有變更通知的回調函數，傳入參數為{tableName,timeTag}，給了而非函數者視為未給，取預設，opt.debug為true時提示，預設null
 * @param {Function} [opt.getBeforeUpdateTableTags=null] 輸入更新各資料表時間戳前的回調函數，傳入參數為{oldTableTags,newTableTags}，給了而非函數者視為未給，取預設，opt.debug為true時提示，預設null
 * @param {Function} [opt.getAfterUpdateTableTags=null] 輸入更新各資料表時間戳後的回調函數，傳入參數為{oldTableTags,newTableTags}，給了而非函數者視為未給，取預設，opt.debug為true時提示，預設null。上述四個回調函數皆轉傳w-serv-webdata
 * @param {Boolean} [opt.logDetail=false] 輸入診斷輸出是否還原為完整細節(含資料值與錯誤原文，供除錯)，作用於本套件自身之診斷輸出(未監聽error時之console.error與error監聽器同步拋錯時之通報，見opt.funLog)，並交給w-serv-webdata與w-conver-hapi(介面同wsemi之getDiag)。預設false時診斷輸出只含固定標籤與不含資料值、使用者id、token及錯誤原文之摘要(例如回調函數於停止後才拋錯時，只輸出回調函數名稱與錯誤之類別、代碼；本套件自身者為標籤'[w-serv-hapi] error'加安全摘要，見opt.funLog)；憑證與token(網址帳密、password、token、Authorization、Bearer等鍵值，及opt.getToken所得者)無論如何皆遮罩為'***'(由wsemi之getDiag提供，範圍與限制見w-serv-webdata之opt.logDetail)。給了而非布林值者視為未給，取預設，opt.debug為true時提示，預設false
 * @param {Function} [opt.funLog=null] 輸入診斷輸出函數(label, safe, detail)，作用於本套件自身之診斷輸出，並交給w-serv-webdata與w-conver-hapi(例如請求失敗而重試之訊息)。給予時診斷輸出只交給它而不寫console：label為固定標籤，safe為不含資料值之摘要，detail為完整細節(該錯誤之拷貝，含資料值與錯誤原文，憑證與token已遮罩為'***'；無細節者不傳)，供使用端遮罩或轉送至自己的日誌；其拋錯與回傳promise之reject皆被吞下，不影響本套件流程。給了而非函數者視為未給，取預設，opt.debug為true時提示。涵蓋本套件、w-serv-webdata與w-conver-hapi之診斷輸出，不涵蓋其他下層(w-serv-broadcast、w-sync-webdata)自身之輸出。本套件自身之診斷輸出共兩項：①回傳之事件物件無error監聽者時其自發error之內容(getToken之拋出值或reject值、建立資料同步時之非預期例外)——label為固定標籤'[w-serv-hapi] error'，safe為{ from, errType, errCode }(from為固定詞彙之來源別：getToken、startSync；errType為錯誤類別；errCode為白名單內之系統與Node錯誤代碼；皆不含錯誤訊息文字與資料值)，detail為遮罩後之錯誤細節(經wsemi之getDiag，憑證樣式遮罩為'***'；本套件不持有token與後端秘密，不認識之裸字串密碼與token不在保證內)；未給funLog時預設console.error(label, safe)，opt.logDetail為true時改為console.error(label, detail)；②error監聽器同步拋錯時之通報(由wsemi之evEmit攔截後經getDiag輸出，行程不崩潰)——label為固定標籤'[wsemi w-serv-hapi] listener threw'，safe為{ errType, errCode }(監聽器所拋錯誤之類別與代碼，不含拋出值)，detail為{ event, err }(err為監聽器之拋出值，憑證樣式遮罩為'***')，輸出規則同①：預設console.error(label, safe)，opt.logDetail為true時改為console.error(label, detail)，給予funLog時只交給它。有error監聽者而其未拋錯時照常派發，不寫console亦不呼叫funLog(交給監聽器之值，除getToken之拋出值外不經本套件遮罩)。opt.useShowLog之基本資訊行不屬診斷輸出，不經funLog，預設null
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，格式為(e)=>{}，供測試與診斷以事件(而非等待毫秒)同步，轉傳w-serv-webdata，其再原樣轉交所包之w-serv-broadcast前端之opt.onTrace。事件種類(start、tick、request、result、emit、deliver、report、stop)與欄位、時機及回調之契約(同步呼叫、e為凍結物件、拋錯與回傳之rejection皆忽略)以w-serv-webdata與w-serv-broadcast之JSDoc為準，本套件不增減事件；w-sync-webdata之onTrace不轉交(同w-serv-webdata)。w-conver-hapi前端另有同名之opt.onTrace(重試退避與合併輪詢之事件)，本套件不轉交(本選項只到達w-serv-webdata)。給了而非函數者視為未給，取預設，opt.debug為true時提示，預設null
 * @param {Boolean} [opt.useShowLog=true] 輸入是否使用console.log顯示基本資訊布林值，給了而非布林值者取預設，opt.debug為true時提示，預設true
 * @param {Boolean} [opt.debug=false] 輸入是否提示給錯之選項，須恰為true才生效。為true時，useWaitToken、tokenTimeoutMs、useShowLog、getRefreshState、getRefreshTable、getBeforeUpdateTableTags、getAfterUpdateTableTags、onTrace、logDetail、funLog給了而型別不對或讀取拋錯、致取預設者各提示一則(同一鍵每行程只提示一次，不論useWaitToken)，全文如'[w-serv-hapi WServHapiClient] invalid opt.getRefreshState: must be a function, using default none'，不含傳入之值；有給有效之opt.funLog時只交給它(全文, { fn, reason, key })，否則以console.warn輸出。並交給w-serv-webdata，getToken得到不可用之型別者由其提示一則。未知之鍵(例如拼錯鍵名)不提示，預設false
 * @returns {Object} 回傳事件物件，為w-conver-hapi之瀏覽器端事件物件，建立資料同步時由w-serv-webdata於同一物件上擴充，建構後即可使用(useWaitToken=true而尚在等待token時亦然)。可監聽error事件，本套件、w-conver-hapi與w-serv-webdata各層之error皆於其上發出，內容依來源層而異：w-conver-hapi為每次請求嘗試失敗之訊息字串，w-serv-broadcast為{msg,err}，w-sync-webdata為{msg,err,tableName,timeTag}或{msg,err}，本套件為getToken之拋出值(含憑證樣式者經wsemi之getDiag之diag.err遮罩，不含者原樣)；本套件自發之error(等待token期間getToken之拋錯)於建構子回傳後才發出，故須於new之後立即監聽；未監聽error時，本套件與w-serv-broadcast、w-sync-webdata之error改以console.error輸出，w-conver-hapi與w-serv-webdata之error不輸出；本套件之輸出預設只含固定標籤'[w-serv-hapi] error'與錯誤類別、代碼之安全摘要，不含getToken之拋出值與其他錯誤訊息文字，細節由opt.logDetail或opt.funLog取得(見opt.funLog)；error監聽器之同步拋錯不會使行程崩潰(改以console.error輸出固定標籤'[wsemi w-serv-hapi] listener threw'與錯誤類別、代碼之安全摘要，不含拋出值；opt.logDetail為true時改輸出遮罩後之細節，給予opt.funLog時只交給它而不寫console，見opt.funLog)。設定錯誤(例如useWaitToken=true而未給getToken，getToken、getServerMethods、recvData有給但非函數，或url給了而無效)於建構時同步拋出；執行環境須具AbortController(停止時中止在途請求所需)，缺者useWaitToken=false時於建構時同步拋出，true時於取得token後發出error事件且不建立資料同步。停止時呼叫其clearBroadcast與clearSync，兩者皆須呼叫(只呼叫clearSync時輪詢照常進行，Node行程不會結束；只呼叫clearBroadcast時資料同步之下層照常運作，停止時在途之同步表請求被中止而由其發出一則帶表名之error)，建立資料同步後兩者為w-serv-webdata所提供；等待token期間呼叫任一者即取消等待，於等待期間取得之函數參照於建立資料同步後呼叫亦轉為w-serv-webdata之同名函數；皆可重複呼叫。兩者皆呼叫後不再送出本套件與下層自身之請求(輪詢、取得函數清單、時間戳與同步表資料)，停止時在途者一併中止：不再重試、不再發出其各次嘗試失敗之error、不再為其呼叫getToken，亦不再撐住Node行程(各層之條件：w-conver-hapi 2.1.8、w-serv-broadcast 1.1.9、w-serv-webdata 1.1.12以上，本套件之相依已滿足；dist以建置時內嵌之版本為準)；伺服器已開始之處理照常完成而其結果忽略。停止為終態，不再恢復輪詢；使用端經getServerMethods所取得之函數於停止後仍可呼叫，且其呼叫與直接呼叫本物件之execute、upload、download者皆不受停止影響：照常完成或依retryMain等之重試後失敗，其間各次嘗試失敗之error仍於本物件發出；其中upload於合併階段之輪詢依w-conver-hapi之設計持續至伺服器端應用接受為止，兩端皆停止後即無上界(error不止、promise懸置、Node行程不結束)，故execute、upload、download宜自帶opt.signal(例如AbortSignal.timeout)以便中止(見w-conver-hapi)。建立資料同步後token失效(例如登出)不會回到等待，輪詢與請求持續失敗並發出error，請停止後另建新實體等待。宜先停止前端再停止伺服器：先停伺服器時，前端於停止前之輪詢失敗皆發出error事件。useShowLog只控制本套件自身之基本資訊，下層之診斷輸出(例如w-conver-hapi之重試訊息)由opt.logDetail與opt.funLog控制。回傳物件上下層所掛之其他函數(例如updateTableTags、pollingTableTags)非本套件之契約
 * @example
 *
 * // import fs from 'fs'
 * import WServHapiClient from './src/WServHapiClient.mjs'
 *
 * async function client() {
 *
 *     //WServHapiClient
 *     let instWServHapiClient = new WServHapiClient({
 *         url: 'http://localhost:8080',
 *         useWaitToken: false,
 *         getToken: () => {
 *             return 'token-for-test' //Vue.prototype.$store.state.userToken
 *         },
 *         getServerMethods: (r) => {
 *             console.log('getServerMethods', r)
 *             //Vue.prototype.$fapi = r
 *
 *             //select tabA
 *             r.tabA.select(({ prog, p, m }) => {
 *                 console.log('select tabA', prog, p, m)
 *             })
 *                 .then((res) => {
 *                     console.log('r.tabA.select then', res)
 *                 })
 *                 .catch((err) => {
 *                     console.log('r.tabA.select catch', err)
 *                 })
 *
 *             //select tabB
 *             r.tabB.select(({ prog, p, m }) => {
 *                 console.log('select tabB', prog, p, m)
 *             })
 *                 .then((res) => {
 *                     console.log('r.tabB.select then', res)
 *                 })
 *                 .catch((err) => {
 *                     console.log('r.tabB.select catch', err)
 *                 })
 *
 *             //uploadFile
 *             r.uploadFile({
 *                 name: 'zdata.b1',
 *                 u8a: new Uint8Array([66, 97, 115]),
 *             }, ({ prog, p, m }) => {
 *                 console.log('uploadFile', prog, p, m)
 *             })
 *
 *             //add
 *             r.add({
 *                 pa: 1,
 *                 pb: 2.5,
 *             }, ({ prog, p, m }) => {
 *                 console.log('add', prog, p, m)
 *             })
 *                 .then((res) => {
 *                     console.log('add then', res)
 *                 })
 *                 .catch((err) => {
 *                     console.log('add catch', err)
 *                 })
 *
 *         },
 *         recvData: (r) => {
 *             console.log('recvData', r)
 *             //Vue.prototype.$store.commit(Vue.prototype.$store.types.UpdateTableData, r)
 *         },
 *         getRefreshState: (r) => {
 *             console.log('getRefreshState', 'needToRefresh', r.needToRefresh)
 *         },
 *         getRefreshTable: (r) => {
 *             console.log('getRefreshTable', 'tableName', r.tableName, 'timeTag', r.timeTag)
 *         },
 *         getBeforeUpdateTableTags: (r) => {
 *             console.log('getBeforeUpdateTableTags', 'needToRefresh', JSON.stringify(r.oldTableTags) !== JSON.stringify(r.newTableTags))
 *         },
 *         getAfterUpdateTableTags: (r) => {
 *             console.log('getAfterUpdateTableTags', 'needToRefresh', JSON.stringify(r.oldTableTags) !== JSON.stringify(r.newTableTags))
 *         },
 *     })
 *
 *     instWServHapiClient.on('error', (err) => {
 *         console.log(err)
 *     })
 *
 *     //停止(例如登出時): clearBroadcast與clearSync兩者皆須呼叫, 之後再停止伺服器
 *     // instWServHapiClient.clearBroadcast()
 *     // instWServHapiClient.clearSync()
 *
 * }
 * client()
 *
 * // getServerMethods {
 * //   tabA: {
 * //     select: [AsyncFunction: f],
 * //     insert: [AsyncFunction: f],
 * //     save: [AsyncFunction: f],
 * //     del: [AsyncFunction: f]
 * //   },
 * //   tabB: {
 * //     select: [AsyncFunction: f],
 * //     insert: [AsyncFunction: f],
 * //     save: [AsyncFunction: f],
 * //     del: [AsyncFunction: f]
 * //   },
 * //   uploadFile: [AsyncFunction: f],
 * //   add: [AsyncFunction: f]
 * // }
 * // select tabA 100 98 upload
 * // select tabB 100 98 upload
 * // add 100 107 upload
 * // getBeforeUpdateTableTags needToRefresh true
 * // getRefreshState needToRefresh true
 * // getRefreshTable tableName tabA timeTag tag-1
 * // select tabA 100 246 download
 * // r.tabA.select then [
 * //   { id: 'id-tabA-peter', name: 'peter', value: 123 },
 * //   { id: 'id-tabA-rosemary', name: 'rosemary', value: 123.456 },
 * //   { id: 'id-tabA-kettle', name: 'kettle', value: 456 }
 * // ]
 * // add 100 93 download
 * // add then result: pa+pb=3.5
 * // recvData {
 * //   tableName: 'tabA',
 * //   timeTag: 'tag-1',
 * //   data: [
 * //     { id: 'id-tabA-peter', name: 'peter', value: 123 },
 * //     { id: 'id-tabA-rosemary', name: 'rosemary', value: 123.456 },
 * //     { id: 'id-tabA-kettle', name: 'kettle', value: 456 }
 * //   ]
 * // }
 * // getAfterUpdateTableTags needToRefresh false
 * // select tabB 100 194 download
 * // r.tabB.select then [
 * //   { id: 'id-tabB-peter', name: 'peter', value: 123 },
 * //   { id: 'id-tabB-rosemary', name: 'rosemary', value: 123.456 }
 * // ]
 * // getBeforeUpdateTableTags needToRefresh true
 * // getRefreshState needToRefresh true
 * // getRefreshTable tableName tabA timeTag tag-2
 * // recvData {
 * //   tableName: 'tabA',
 * //   timeTag: 'tag-2',
 * //   data: [
 * //     { id: 'id-tabA-peter', name: 'peter', value: 'value-1' },
 * //     { id: 'id-tabA-rosemary', name: 'rosemary', value: 123.456 },
 * //     { id: 'id-tabA-kettle', name: 'kettle', value: 456 }
 * //   ]
 * // }
 * // getAfterUpdateTableTags needToRefresh false
 * // getBeforeUpdateTableTags needToRefresh true
 * // getRefreshState needToRefresh true
 * // getRefreshTable tableName tabA timeTag tag-3
 * // recvData {
 * //   tableName: 'tabA',
 * //   timeTag: 'tag-3',
 * //   data: [
 * //     { id: 'id-tabA-peter', name: 'peter', value: 'value-2' },
 * //     { id: 'id-tabA-rosemary', name: 'rosemary', value: 123.456 },
 * //     { id: 'id-tabA-kettle', name: 'kettle', value: 456 }
 * //   ]
 * // }
 * // getAfterUpdateTableTags needToRefresh false
 * // getBeforeUpdateTableTags needToRefresh true
 * // getRefreshState needToRefresh true
 * // getRefreshTable tableName tabA timeTag tag-4
 * // recvData {
 * //   tableName: 'tabA',
 * //   timeTag: 'tag-4',
 * //   data: [
 * //     { id: 'id-tabA-peter', name: 'peter', value: 'value-3' },
 * //     { id: 'id-tabA-rosemary', name: 'rosemary', value: 123.456 },
 * //     { id: 'id-tabA-kettle', name: 'kettle', value: 456 }
 * //   ]
 * // }
 * // getAfterUpdateTableTags needToRefresh false
 * // getBeforeUpdateTableTags needToRefresh true
 * // getRefreshState needToRefresh true
 * // getRefreshTable tableName tabA timeTag tag-5
 * // recvData {
 * //   tableName: 'tabA',
 * //   timeTag: 'tag-5',
 * //   data: [
 * //     { id: 'id-tabA-peter', name: 'peter', value: 'value-4' },
 * //     { id: 'id-tabA-rosemary', name: 'rosemary', value: 123.456 },
 * //     { id: 'id-tabA-kettle', name: 'kettle', value: 456 }
 * //   ]
 * // }
 * // getAfterUpdateTableTags needToRefresh false
 * // getBeforeUpdateTableTags needToRefresh true
 * // getRefreshState needToRefresh true
 * // getRefreshTable tableName tabA timeTag tag-6
 * // recvData {
 * //   tableName: 'tabA',
 * //   timeTag: 'tag-6',
 * //   data: [
 * //     { id: 'id-tabA-peter', name: 'peter', value: 'value-5' },
 * //     { id: 'id-tabA-rosemary', name: 'rosemary', value: 123.456 },
 * //     { id: 'id-tabA-kettle', name: 'kettle', value: 456 }
 * //   ]
 * // }
 * // getAfterUpdateTableTags needToRefresh false
 *
 */
function WServHapiClient(opt = {}) {

    //rd, 選項讀取器(wsemi之getOptReader): 每鍵只於建構時讀一次, 不得另以lodash之get或展開opt取值(規則帳本R17)
    //assertOpt使opt給了而非一般物件者(字串、陣列、類別實例等)於此拋錯(同伺服器端)
    let rd = getOptReader('w-serv-hapi WServHapiClient', opt, { keys: KEYS }).assertOpt()

    //optConver, 只供w-conver-hapi使用者: 內容由其單一擁有而不檢查(R1), 只要求讀得到
    let optConver = Object.fromEntries(KEYS_CONVER.map((k) => {
        return [k, rd.strict(k, undefined, () => true, 'a readable value')]
    }))

    //useWaitToken, 給錯者視為未指定(其預設即不等待)
    let useWaitToken = rd('useWaitToken', false, isbol, 'a boolean', 'false')

    //getToken, getServerMethods, recvData, 給了而非函數者拒絕: 改用預設會使身分或資料無聲遺失; 訊息與w-serv-webdata前端逐字相同
    //useWaitToken=true時w-serv-webdata延後至取得token才建構, 故於此先檢核, 使兩種useWaitToken之結果相同
    //兩處規則之一致由test/unit-client-init.test.mjs以行為比對守住

    //getToken, 本套件於等待token時自行呼叫, 另轉交w-conver-hapi(放於headers供verifyConn驗證)與w-serv-webdata(放於數據內供getUserIdByToken取得使用者id), 三處對回傳值之規則見checkToken
    let getToken = rd.strict('getToken', null, isCallbackFun, 'a function')
    if (getToken === null) {
        if (useWaitToken) {
            throw new Error('invalid opt.getToken: must be given when opt.useWaitToken is true')
        }
        getToken = () => {
            return ''
        }
    }

    //tokenTimeoutMs, 同一個值交兩個下層: w-conver-hapi為標頭、w-serv-webdata為數據與輪詢各自呼叫getToken, 只交其一者另一處之時限即為其預設; 無效時由本套件提示恰一則
    let tokenTimeoutMs = rd.int('tokenTimeoutMs', 10000, { use: 'timer', min: 1 }, 'an integer from 1 to 2147483647')

    //getServerMethods, recvData, 於w-serv-webdata為必填, 由本套件提供預設
    let getServerMethods = rd.strict('getServerMethods', () => {}, isCallbackFun, 'a function')
    let recvData = rd.strict('recvData', () => {}, isCallbackFun, 'a function')

    //kpHook, 選用之回調: 給錯者視為未給而取null(不呼叫), opt.debug為true時由讀取器提示; 交給w-serv-webdata者為已定之值, 故其不重複提示
    let kpHook = Object.fromEntries(['getRefreshState', 'getRefreshTable', 'getBeforeUpdateTableTags', 'getAfterUpdateTableTags', 'onTrace'].map((k) => {
        return [k, rd(k, null, isCallbackFun, 'a function', 'none')]
    }))

    //useShowLog
    let useShowLog = rd('useShowLog', true, isbol, 'a boolean', 'true')

    //logDetail, funLog, 診斷輸出之選項, 本套件與各下層同用已讀之值
    let logDetail = rd('logDetail', false, isbol, 'a boolean', 'false')
    let funLog = rd('funLog', null, isfun, 'a function', 'none')

    //optWebdata, 其餘選項整包轉交w-serv-webdata(同伺服器端, 下游新增之選項無須本套件逐項列舉); 不可展開rd.rest之結果(見伺服器端)
    let optWebdata = Object.assign(rd.rest([...KEYS, 'debug']), { debug: rd.debug, logDetail, funLog, getToken, tokenTimeoutMs, getServerMethods, recvData, ...kpHook })

    //instWConverClient, w-conver-hapi前端之事件物件, 其建構不連線亦不起計時器, 故於回傳前即建立: useWaitToken=true而等待token期間亦可監聽error並停止
    //轉傳選項原樣交w-conver-hapi, 本套件不另訂預設與檢核(同伺服器端, 見規則帳本R1)
    //logDetail, funLog亦交給w-conver-hapi前端, 使其診斷輸出(如重試之訊息)同受兩鍵控制; 其onTrace與本套件之onTrace不同義, 不轉交
    let instWConverClient = new WConverhpClient({ ...optConver, getToken, tokenTimeoutMs, logDetail, funLog })

    //emitError, 本套件自發之error(等待token期間getToken之拋錯)經wsemi之evEmit發出, 監聽器之同步拋錯不使行程崩潰
    //why: 原於catch內對事件物件emit, 失敗時再拋出而成未處理之rejection, 使Node行程崩潰
    //無error監聽者時改以console.error輸出, 失敗不可無聲(同w-serv-broadcast、w-sync-webdata; 規則帳本R10、R11)
    //一律經wsemi之getDiag之出口diag(R16; 診斷輸出與遮罩由wsemi單一擁有, 本套件不另寫): 預設只輸出固定標籤'[w-serv-hapi] error'與{ from(固定詞彙之來源別), errType, errCode }, opt.logDetail為true時輸出遮罩憑證後之細節, opt.funLog給予時只交給它
    //why: getToken之拋出值與reject值為使用端回調所給之外來值, 可含使用者識別與使用端自填之值, 其不含憑證樣式者遮罩不會處理, 原樣印出會寫入使用端日誌
    //本套件不持有靜態秘密(token為getToken之動態回傳值, 取得後由w-serv-webdata之token簿記住), 故不給秘密清單, 只套通用憑證樣式(網址帳密、password=、token=、Authorization、Bearer等), 不含者原樣(身分不變):
    //①console出口(無error監聽者)依上; ②交給error監聽器之值原樣, 但getToken之拋出值或reject值為使用端回調所給之外來值, 於catch站點(checkToken)先經diag.err遮罩, 與useWaitToken=false時由w-serv-webdata遮罩getToken之拋錯一致, 有監聽者時不寫console亦不呼叫funLog;
    //startSync之例外只會是w-serv-webdata建構時之固定詞彙錯誤(設定已先檢核, 建構中不執行使用端回調), 不遮罩; 不以近期取得之token作秘密: 其只會作用於上述固定詞彙錯誤(挖空後可反推短token), getToken拋錯時亦恆無已取得之token
    let diag = getDiag({ logDetail, funLog }, { safeKeys: ['from'], nested: ['err'] })
    //optEmit, evEmit攔截使用端error監聽器之同步拋錯後, 通報亦屬本套件之診斷輸出, 故logDetail、funLog與上同源一併交給evEmit, 由其經getDiag輸出:
    //預設只輸出固定標籤'[wsemi w-serv-hapi] listener threw'與{ errType, errCode }(不含拋出值), logDetail為true時輸出遮罩後細節, funLog給予時只交給它而不寫console(同伺服端)
    let optEmit = { tag: 'w-serv-hapi', logDetail, funLog }
    let emitError = (err, from) => {
        if (instWConverClient.listenerCount('error') === 0) {
            diag('[w-serv-hapi] error', { from, ...diag.brief(err) }, () => err, 'error')
            return
        }
        evEmit(instWConverClient, 'error', [err], optEmit)
    }

    //startSync, 建立資料同步: w-serv-webdata於同一事件物件上擴充並回傳之(建構時即開始輪詢), 並以其clearBroadcast、clearSync覆寫等待期間之同名函數
    let started = false
    let kpClear = {}
    let startSync = () => {
        new WServWebdataClient(instWConverClient, optWebdata)
        started = true
        kpClear = {
            clearBroadcast: instWConverClient.clearBroadcast,
            clearSync: instWConverClient.clearSync,
        }
    }

    //clearBroadcast, clearSync, 回傳前即掛上, 使等待token期間亦可停止: 取消等待, 其後不建立資料同步; 已建立者轉呼叫w-serv-webdata所提供之同名函數(供等待期間即取得函數參照者)
    //名稱沿用w-serv-webdata之clearBroadcast、clearSync(不可命名為stop, 見規則帳本R4)
    //建立資料同步後轉呼叫之w-serv-webdata包裝, 1.1.12起並中止其自身在途之請求(經w-conver-hapi 2.1.8之opt.signal), w-serv-broadcast 1.1.9起中止在途之輪詢; 本套件不另中止(R12)
    let cleared = false
    let tWait = null
    for (let name of ['clearBroadcast', 'clearSync']) {
        instWConverClient[name] = () => {
            cleared = true
            if (tWait !== null) {
                clearTimeout(tWait)
                tWait = null
            }
            if (started && isfun(kpClear[name])) {
                kpClear[name]()
            }
        }
    }

    //未等待token: 同步建立資料同步, 建構失敗直接拋給使用端
    if (!useWaitToken) {
        startSync()
        return instWConverClient
    }

    //checkToken, 等待getToken得到有效之token(非空字串或有限數字)後才建立資料同步
    //不設次數上限: 使用者何時登入不定; 原以wsemi之waitFun等待, 其預設200次(約20秒)即放棄, 其後對null發出error而使行程崩潰
    //前一次檢查結束後才排下一次, getToken回傳之promise未結束前不重疊呼叫; 首次檢查亦於建構子回傳後才進行, 使其error送達new之後才掛上之監聽
    //getToken拋錯或reject時發出一則error事件並停止等待(不建立資料同步); 停止後不再發出事件
    if (useShowLog) {
        console.log('waiting token...')
    }
    let checkToken = async () => {
        tWait = null
        let token = ''
        try {
            token = await getToken() //不先以型別判定是否須等待: 可等待之物件不只Promise
        }
        catch (err) {
            if (!cleared) {
                emitError(diag.err(err), 'getToken') //getToken之拋出值與reject值為使用端回調所給之外來值
            }
            return
        }
        if (cleared) {
            return
        }
        if (!isestr(token) && !Number.isFinite(token)) { //有無token之判定同w-serv-webdata送出時之規則(其cvToken), 由test/unit-client-init.test.mjs逐型別比對守住
            tWait = setTimeout(checkToken, 100)
            return
        }
        if (useShowLog) {
            console.log('get token')
        }
        try {
            startSync()
        }
        catch (err) {
            emitError(err, 'startSync') //設定已於建構時檢核, 此處僅剩非預期之例外
        }
    }
    tWait = setTimeout(checkToken, 0)

    return instWConverClient
}


export default WServHapiClient
