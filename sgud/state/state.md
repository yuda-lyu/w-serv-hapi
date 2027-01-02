# 現況

本檔記當前已開發功能之最新狀態(各功能做到哪裡、對應之規則帳本條目與測試檔、已知缺口與待辦、最近一次驗證或發布之版本),只記現況、不寫過程(過程見 `sgud/exp/experience.md`,藍圖見 `sgud/rule/rulebook.md`).

## 版本與相依

- 套件版本(package.json):1.1.97;本檔所記之程式晚於 1.1.97.發布與升版由使用者或主控處理.
- 相依:w-conver-hapi ^2.1.94、w-serv-gate ^1.0.9、w-serv-webdata ^1.1.110、wsemi ^1.9.138;devDependencies:w-orm-lowdb ^1.0.123、w-package-tools ^1.1.51.
- **須用 w-serv-gate 1.0.9 以上與 w-conver-hapi 2.1.94 以上**(`genExtMiss`、`gate: { check }`、`maxConns` 等),`package.json` 之範圍已提升.
- dist 由發布流程重建(內嵌下層).

## 功能現況

| 功能 | 規則 | 測試檔 | 現況 |
|---|---|---|---|
| 選項之讀取:每鍵只於建構時讀一次、`opt` 須為一般物件、一般之鍵給錯取預設(`opt.debug` 時提示)、必填與安全相關之鍵給錯即拋、`apis` 與 `corsOrigins` 內容讀取拋錯者以固定訊息拒絕 | R1、R5、R9、R17 | api-opt-read、api-options、api-exposure、unit-client-init、api-table-tags | 完成;舊名 `fnTableTags` 已移除 |
| 選項轉交下層(`checkTimeoutMs`、`maxClients`、`maxNodes`、`maxConns`、`maxSizeUpload`、`sysFuncsPublic`、`onTrace`、`funLog`、`logDetail`、`debug`;前端 `tokenTimeoutMs`) | R1、R14、R20 | api-opt-forward、api-client-token、api-sys-funcs、api-ontrace、unit-optDoc | 完成;前端 `tokenTimeoutMs` 由本套件讀後交 w-serv-webdata 與 w-conver-hapi,時限範圍見 L17;`onTrace` 只到 w-serv-webdata 與 w-serv-broadcast,不轉交 w-conver-hapi(其前端同名選項之事件不同) |
| `opt.apis` 之 `gate`(`'public'`、`'login'`、`{ check: fn }`)、固定之失敗回覆與 error 事件、有空位者指出第幾項、`directory` 與 `file` 處理函數不論 `useInert` 皆可用 | R17、R18、R22 | api-gate、api-opt-read | 完成;由 w-serv-gate 供給,採外部模式;路由定義之副本至多 6 層 |
| 靜態路由不提供上傳暫存夾 | R25 | api-static-upload-temp | 完成;判定由 w-conver-hapi 之 `genIsInUploadTemp` 供給 |
| 收路徑之選項以建構當下之工作目錄定案 | R26 | api-path-fixed | 完成 |
| 綁定之位址(`host`) | R9 | api-listen-addr | 完成;未給者聽全部介面 |
| 未命中路由而帶本體者於收取本體前回覆 | R19 | api-miss-body | 完成;由 w-serv-gate 之 `genExtMiss` 供給 |
| 請求本體之後還有不合語法之內容、`download` 串流失敗時服務照常 | R24 | api-keep-serving | 完成;由下層供給,本套件以測試守住 |
| 執行期間加表(`getInstWConverServer()` 所得實體之 `addTables`) | R1 | api-opt-forward | 完成;由 w-serv-webdata 供給,用法見 README |
| 未給 `verifyConn` 之啟動提示、非函數即拋 | R9、R21 | api-opt-read、api-verify-upload | 完成 |
| 設定錯誤同步拋出、環境錯誤走 error 事件、建構期 error 延後轉出 | R2、R3 | api-options、api-verify-upload、api-error-listener | 完成 |
| stop 與資源釋放 | R4、R12 | api-options、api-client-stop、api-serv-stop | 完成;經 w-conver-hapi 之 `stop`,等待中之切片回應與進行中之合併隨之收尾;失敗事件為遮罩後之原錯誤(保留代碼) |
| process 全域監聽不註冊 | R6 | api-options | 完成 |
| 曝露與存取控制選項(useInert、pathStaticFiles、corsOrigins) | R9 | api-exposure、api-cors | 完成 |
| 前端(url、useWaitToken、getToken、停止) | R10、R11、R12 | unit-client-init、api-client-wait-token、api-client-token、api-client-stop、api-error-listener | 完成;token 為字串或有限數字,判定與 w-serv-webdata 相同,亦可為以之完成之 Promise 或 thenable |
| 身分驗證責任與系統函數關卡(`sysFuncsPublic`) | R13 | api-sys-funcs、api-sync-authorize、api-authorize | 完成:預設三者皆公開(相容);輪詢之身分與 clientId 綁定,由無身分變有身分者下一輪即放行 |
| 診斷輸出:預設只輸出安全摘要,`logDetail`、`funLog` 取細節;遮罩由 wsemi 單一擁有;error 監聽器拋錯之通報同受控制 | R11、R14、R15、R16 | api-diaglog、api-diaglog-console、api-diaglog-mask、api-error-listener | 完成;兩鍵同時作用於本套件、w-serv-webdata、w-conver-hapi |
| 測試 port 配發 | R7 | unit-ports | 完成 |

跨套件規格〈服務端之檢測原則〉D1～D6 之現況見 R23.

## 最近一次驗證(2027-01-02,晚於 1.1.97)

- 相依:w-conver-hapi 與 w-serv-gate 以解析掛鉤指到其原始碼(晚於 2.1.93、晚於 1.0.8),w-serv-webdata 1.1.110、wsemi 1.9.138;Node 26.15.1.加入 `maxConns` 轉交後,另以發布版之 w-conver-hapi 2.1.94、w-serv-gate 1.0.9 執行全套,371 案通過,0 失敗.
- 全套(`test/*.test.mjs`):370 案通過,0 失敗.新測試對改前之 `src`:12 案轉紅,逾時 0,載入失敗 0.
- 變異檢查(改動之行):76 項中首輪抓到 69;其餘 7 項中 6 項於補案或加入 `api-opt-forward` 後抓到,1 項等價,逾時 0;逐項見 `sgud/rule/rulebook_mutation.md`.
- 收路徑之選項以掃描工具核對:候選站點 0.eslint 0;README 格式檢查通過.

## 前一次驗證(2026-12-31,晚於 1.1.96)

- 相依:w-conver-hapi 2.1.92、w-serv-webdata 1.1.109、w-serv-broadcast 1.1.96、w-serv-gate 1.0.7、wsemi 1.9.133.全套 357 案通過,0 失敗.
- 兩端 55 個選項逐一以「讀取即拋錯」建構:結果皆與 JSDoc 相符,錯誤與提示皆不含使用端之原文.
- 變異檢查見 `sgud/rule/rulebook_mutation.md`;eslint 0;README 格式檢查通過.

## 已知缺口與待辦

- 依賴本套件而使用 `opt.apis` 者,升級時須於同一次改動為每條路由補 `gate`(README〈Breaking changes〉).
- 使用方須顯式設定 `sysFuncsPublic` 才收緊(L14);換成他人身分須重建前端連線(L13).
- 本套件不持有秘密,不認識之裸字串密碼與 token、不含憑證樣式之錯誤原文與使用端自填之值不在 `logDetail` 細節輸出之遮罩保證內(預設只輸出安全摘要,R16).
- 不轉交 w-conver-hapi 前端之 `onTrace`(重試與合併輪詢事件):與本套件之 `onTrace` 同名而事件不同;使用端有需要時再以另一名稱提供(主控裁定 2026-12-30).
- 前端 `useWaitToken: true` 之等待期沒有時限(L17).
- 其餘已知限制見帳本 L2、L9～L12.
