# 回饋(提案紀錄)

本檔只增不改:任務中發現之自有套件、全域技能、全域設定之調整與抽提提案;處置結果另記一列並寫明承接哪一列.內容以 `#N` 起首,他處引用寫「回饋 #N」.

| 日期 | 類別 | 對象 | 內容 | 依據 |
|---|---|---|---|---|
| 2026-12-25 | 自有套件 | w-serv-gate | #1 紀錄之 `reason` 為給人讀之文字,使用端要分辨「檢查函數拋錯」「逾時」與「處理函數自己拋出 401」時只能比對該文字,文字一改即靜默失效.建議紀錄另給穩定之代碼(例如 `code: 'verifyThrew'`、`'verifyTimeout'`),`reason` 照舊 | `src/WServHapiServer.mjs` 之 `onGateLog`;規則 R18 |
| 2026-12-25 | 自有套件 | w-serv-gate | #2 建構時先檢查路由定義而不註冊,現須另建一台 `route` 為空函數之伺服器再 `attach` 與 `route`.建議提供只檢查之方法(例如 `gate.check(routes, server)`),供「定義須早於資源建立時檢查、註冊須晚於外掛載入」之使用端 | `src/WServHapiServer.mjs` 之 `gateDry`;規則 R18 |
| 2026-12-25 | 自有套件 | w-conver-hapi、w-serv-gate | #3 檢查函數回傳非 Promise 之 thenable 時,前者一律拒絕、後者等其結果;同一個 `verifyConn` 用於兩者而結果不同.建議統一處置並寫入兩者之文件 | 規則帳本 L16 |
| 2026-12-28 | 處置 | w-conver-hapi | #4 承接 #3:已處理,w-conver-hapi 2.1.88 起通訊路由亦等 thenable 之結果,兩者相同 | 規則帳本 L16;w-conver-hapi 2.1.88 之〈Breaking changes〉 |
| 2026-12-28 | 自有套件 | w-conver-hapi | #5 前端為組成 `authorization` 標頭而呼叫 `getToken` 之處沒有時限:該次之 Promise 不結束時,請求不送出、不報錯,上層之輪詢隨之停住而沒有任何通知.w-serv-webdata 之 `tokenTimeoutMs` 只管它自己之呼叫.建議該處亦有時限,逾時以錯誤拒絕(選項名與 w-serv-webdata 一致者佳) | 規則帳本 L17;以 `tokenTimeoutMs: 300`、第 2 次呼叫起不結束之 `getToken` 實測:共呼叫 2 次、0 則錯誤、不再輪詢 |
| 2026-12-28 | 全域技能 | role-coder-for-test | #6 §5〈埠〉可補一句:開發機上常駐之本機服務所聽之埠(例如本機事件中樞之 8717)列為保留,測試不得配發;平時伺服器聽全部介面者撞不到,改以只聽回送位址之設定執行才會 `EADDRINUSE`,看起來像偶發紅 | `test/tools/ports.mjs` 之 `reserved.localService` |
