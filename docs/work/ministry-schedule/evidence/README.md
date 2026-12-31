# 服事表 Mock 元件瀏覽器驗證

本目錄保存當時的截圖和結果。下文提到的測試腳本及來源快照位於執行時的雲端工作區，沒有隨此提交保存；截圖不代表後續修改均已重新驗證。

本次以隔離的本機測試頁載入工作區 `src/features/ministry-schedule` 的 React 元件；並非完整 Next.js 網站。Playwright 使用 Chromium 實際操作，測試記錄見 `results.json`，重現腳本見上一層 `verify.cjs`。截圖由該腳本在操作當下擷取。

| 實際操作 | 證據 |
| --- | --- |
| 切換月曆及只看我的服事 | `02-calendar.png`, `03-my-services.png` |
| 勾選 Checklist，關閉並重新開啟後仍保留 | `04-checklist.png` |
| 切換一般會員，確認管理入口隱藏 | `05-member-role.png` |
| 新增 2098/02/01 不可服事時段，重新載入後確認該筆仍顯示 | `06-unavailability.png` |
| 管理畫面、新建空崗草稿、預覽並發布 | `07-management.png`, `12-saved-draft.png`, `13-publication-preview.png`, `14-published.png` |
| 新增崗位及 Checklist 範本 | `08-position-edit.png` |
| 指派編輯者、重新載入、切換至該編輯者身分 | `09-editor-delegation.png`, `11-delegated-editor.png` |
| 顯示統計頁面 | `10-statistics.png` |
| 雙頁籤先後儲存；過期頁籤顯示衝突，先儲存資料未遭覆蓋 | `15-stale-tab-conflict.png`, `conflict-result.json` |

雙頁籤測試腳本為上一層 `verify-conflict.cjs`。這些結果僅涵蓋上表的互動；沒有驗證所有規格案例、真實後端授權、跨使用者與跨裝置同步、通知寄送或部署。localStorage 的讀取與寫入並非原子交易，同時發生的競態無法保證。畫面個人資料仍使用固定模擬會員。測試資料只保存在測試瀏覽器的本機儲存。

## 行動裝置尺寸

在 Chromium 以 390×844 viewport 及觸控模擬執行，載入前將功能目錄複製至 `../mobile-source`，並以 `diff -qr` 確認複製時與工作樹一致；來源 SHA-256 清單見 `mobile-snapshot.json`。工作樹若後續變動，此結果仍僅代表該快照。這不是實機或完整網站測試。

操作腳本 `../mobile/verify-mobile.cjs`、結果 `mobile-results.json`。測試列表、月曆與只看我的服事、個人 Checklist 勾選和關閉、管理頁聚會篩選及切換週次、編輯對話框、一般會員身分及新增不可服事對話框。各狀態檢查頁面未出現橫向溢出；管理對話框另檢查邊界在 viewport 內。`mobile-01-list.png` 至 `mobile-06-member-dialog.png` 為互動時所擷取的畫面。

## 會員選擇及已發布失效指派

使用修復後的一致來源快照 `../member-source-v2`，其檔案雜湊見 `members-snapshot-v2.json`。固定模擬日期及合成會籍資料，執行 `../members/verify-members.cjs` 與 `../members/verify-inactive-member.cjs`。同名辨識及多選、一般排班排除失效／其他教會會員、符合歷史會籍的離會者、歷史資格未知的停用提示、編輯者看到失效標示均通過。一般會員的未結束場次清單與明細遮罩失效者姓名，已結束歷史場次仍保留姓名。結果見 `members-results.json`、`members-inactive-result.json`，畫面見 `members-01-same-name.png` 至 `members-09-historical-name.png`。

這是合成資料下的元件互動測試，不驗證實際會員 API 或後端授權；管理卡片的失效指派呈現未涵蓋。
