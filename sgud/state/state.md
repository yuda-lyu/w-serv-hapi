# 現況

本檔記當前已開發功能之最新狀態(各功能做到哪裡、對應之規則帳本條目與測試檔、已知缺口與待辦、最近一次驗證或發布之版本),只記現況、不寫過程(過程見 `sgud/exp/experience.md`,藍圖見 `sgud/rule/rulebook.md`).

## 版本與相依

- 套件版本(package.json):1.1.92;本檔所記之程式晚於 1.1.92.發布與升版由使用者或主控處理.
- 相依:w-conver-hapi ^2.1.88、w-serv-gate ^1.0.3、w-serv-webdata ^1.1.105(帶入 w-serv-broadcast 1.1.92)、wsemi ^1.9.128;devDependencies:w-orm-lowdb ^1.0.118、w-package-tools ^1.1.44.
- dist 由發布流程重建(內嵌下層).

## 功能現況

| 功能 | 規則 | 測試檔 | 現況 |
|---|---|---|---|
| 選項之讀取:每鍵只於建構時讀一次、`opt` 須為一般物件、一般之鍵給錯取預設(`opt.debug` 時提示)、必填與安全相關之鍵給錯即拋 | R1、R5、R9、R17 | api-opt-read、api-options、api-exposure、unit-client-init、api-table-tags | 完成;舊名 `fnTableTags` 已移除 |
| 選項轉交下層(`checkTimeoutMs`、`maxClients`、`maxNodes`、`maxSizeUpload`、`sysFuncsPublic`、`onTrace`、`funLog`、`logDetail`、`debug`;前端 `tokenTimeoutMs`) | R1、R14、R20 | api-opt-forward、api-sys-funcs、api-ontrace、unit-optDoc | 完成;前端 `getToken` 之時限範圍見 L17;`onTrace` 只到 w-serv-webdata 與 w-serv-broadcast,不轉交 w-conver-hapi(其前端同名選項之事件不同) |
| `opt.apis` 之 `gate`(`'public'`、`'login'`)、固定之失敗回覆與 error 事件 | R18、R22 | api-gate | 完成;由 w-serv-gate 供給,採外部模式 |
| 未命中路由而帶本體者於收取本體前回覆 | R19 | api-miss-body | 完成 |
| 請求本體之後還有不合語法之內容、`download` 串流失敗時服務照常 | R24 | api-keep-serving | 完成;由下層供給,本套件以測試守住 |
| 執行期間加表(`getInstWConverServer()` 所得實體之 `addTables`) | R1 | api-opt-forward | 完成;由 w-serv-webdata 供給,用法見 README |
| 未給 `verifyConn` 之啟動提示、非函數即拋 | R9、R21 | api-opt-read、api-verify-upload | 完成 |
| 設定錯誤同步拋出、環境錯誤走 error 事件、建構期 error 延後轉出 | R2、R3 | api-options、api-verify-upload、api-error-listener | 完成 |
| stop 與資源釋放 | R4、R12 | api-options、api-client-stop | 完成 |
| process 全域監聽不註冊 | R6 | api-options | 完成 |
| 曝露與存取控制選項(useInert、pathStaticFiles、corsOrigins) | R9 | api-exposure、api-cors | 完成 |
| 前端(useWaitToken、getToken、停止) | R10、R11、R12 | unit-client-init、api-client-wait-token、api-client-stop、api-error-listener | 完成 |
| 身分驗證責任與系統函數關卡(`sysFuncsPublic`) | R13 | api-sys-funcs、api-sync-authorize、api-authorize | 完成:預設三者皆公開(相容);輪詢之身分與 clientId 綁定,由無身分變有身分者下一輪即放行 |
| 診斷輸出:預設只輸出安全摘要,`logDetail`、`funLog` 取細節;遮罩由 wsemi 單一擁有;error 監聽器拋錯之通報同受控制 | R11、R14、R15、R16 | api-diaglog、api-diaglog-console、api-diaglog-mask、api-error-listener | 完成;兩鍵同時作用於本套件、w-serv-webdata、w-conver-hapi |
| 測試 port 配發 | R7 | unit-ports | 完成 |

跨套件規格〈服務端之檢測原則〉D1～D6 之現況見 R23.

## 最近一次驗證(sh1538,2026-12-28)

- 相依:w-conver-hapi 2.1.88、w-serv-webdata 1.1.105、w-serv-broadcast 1.1.92、w-serv-gate 1.0.3、wsemi 1.9.128.
- 全套(`test/*.test.mjs`):314 案通過,0 失敗;新增與改動之測試之紅綠對照見 `sgud/rule/rulebook_test.md`.
- 變異檢查(路由、選項、前端三組,未抽樣):306 項中 291 項轉紅;其餘 15 項經實測與原程式之輸出相同(等價).逾時 0 項.
- 使用本套件之下游測試(三個使用端之 `api-*` 與相關之 `unit-*`):改前皆 0 失敗;改後共 6 案轉紅,皆非功能不同(5 案比對 w-serv-webdata 之舊訊息,改寫後之文字見 README〈Breaking changes〉;1 案把無關之 error 事件計入).
- eslint 0;jsdoc 無 ERROR;README 格式檢查通過.
- 其後補 `opt.apis` 取建構當下之副本(R17 第 7 點,新增 2 案,改前皆紅);主控重跑全套:316 案通過,0 失敗(`sh1538full-0241`,2026-12-28).

## 已知缺口與待辦

- 依賴本套件而使用 `opt.apis` 者,升級時須於同一次改動為每條路由補 `gate`(README〈Breaking changes〉).
- 使用方須顯式設定 `sysFuncsPublic` 才收緊(L14);換成他人身分須重建前端連線(L13).
- 本套件不持有秘密,不認識之裸字串密碼與 token、不含憑證樣式之錯誤原文與使用端自填之值不在 `logDetail` 細節輸出之遮罩保證內(預設只輸出安全摘要,R16).
- 待裁示(可選,低優先):是否另轉交 w-conver-hapi 前端之 `onTrace`(重試與合併輪詢事件;目前不轉交).
- 前端 `getToken` 不結束時,兩處沒有時限(L17);w-conver-hapi 之該處已提回饋 #5.
- 其餘已知限制見帳本 L2、L9～L12.
