# 服事表整合邊界 Digest

## 目的與來源

整理首版 Email 通知所需的服務責任與 repo 先例，不把既有單位通知 API 契約外推到服事表。來源包括 [`index.md`](index.md)、通知服務與 service catalog 設計、內部通知 API 文件，以及本對話已確認的管理者需求。

## Repo 可確認的事實

- Service catalog 將網站資料與業務操作歸網站後端；`notification-api` 提供內部通知投遞能力，通知觸發、收件人資格、訊息目的與領域資源識別由呼叫端 domain 決定。[`docs/superpowers/specs/2026-07-08-hhc-service-catalog-and-ownership-design.md:51-76,97-100,220-239`](../../superpowers/specs/2026-07-08-hhc-service-catalog-and-ownership-design.md)
- 內部通知 API 提供 `POST /priv/notifications/send`、狀態查詢及模板預覽；只供內部服務透過 Dapr service invocation、mTLS 及 app-id allowlist 呼叫，瀏覽器不得直接呼叫。[`docs/api/internal-notification-api.md:15-33,35-97`](../../api/internal-notification-api.md)
- unit notification adapter/dialog 有 audience preview、立即提交及歷史狀態 UI 的模式，但其 audience、email/web push channels 與端點只屬於組織單位通知，不是服事通知契約。[`src/features/organizations/notifications-api.ts:1-121`](../../../src/features/organizations/notifications-api.ts); [`src/features/organizations/OrganizationNotificationDialog.tsx:13-93`](../../../src/features/organizations/OrganizationNotificationDialog.tsx)
- Scout 未找到服事專屬通知、checklist 或投遞狀態整合。[`index.md`]

## 使用者已確認的服事通知產品行為

- Email 通知屬首版。
- 單場與批次發布先預覽，預覽不寄信或異動清單。已結束和未結束場次分批處理。預覽後才結束的場次保留草稿，另行歷史預覽，其他場次繼續處理。確認時 Operations 逐場重驗，預覽失效者重新預覽確認。合法批次可部分成功，未發布者不建立本次發布通知或增刪清單。[`spec.md` §3 Q28、Q33、Q35、Q36、Q39、Q42]
- 同場同次發布對同一人合併通知，不同場次各寄一封。本教會有效編輯者均可查發布歷程。斷線後回查原操作，30 秒僅解除畫面等待，結果確定前鎖定該場排班寫入及重發，仍可查閱，會員回報及改期照常，結果確定後逐場自動解鎖。「重新查詢」不產生新命令。通知投遞失敗單獨追蹤，不得當作發布失敗。[`spec.md` §3 Q38、Q40、Q46、Q48、Q50]
- 編輯者於場次結束前發布一場已完成指派的場次時立即通知該場次所有仍有有效台北會籍的指派會員；若該崗位設有 checklist，信件提供該會員個人 checklist 的登入後連結，否則連至場次資料。
- 結束前發布的指派異動只通知受影響者，草稿及結束後的指派更正不寄異動信。會員回報不可服事與已發布指派衝突時，寄給當下所有有效編輯者，包含台北家教會管理者及受委派者。僅與草稿衝突、刪除首次草稿、放棄變更、無異動自動清除變更草稿及歷史補登均不寄信。[`spec.md` §4.1]
- 會員撤回或縮短不可服事時段，使未結束的已發布指派解除最後一筆重疊時，通知當下所有有效編輯者一次。仍重疊或只有草稿的情況無解除通知。[`spec.md` §3 Q58]
- 已發布 MeetingOccurrence 改時間或取消時，通知該場次會籍仍有效的受影響服事者；取消場次從會員排班隱藏且不計入服事統計。 Operations 拒絕已結束場次改成未結束，歷史時間修正須保留稽核並重驗資格及統計。[`spec.md` §3 Q62]
- 對會籍失效者停止後續服事通知，管理頁記錄「未寄送（會籍失效）」，保留指派與編輯者提醒。單純改崗位名稱不寄信，既有清單及進度不變。[`spec.md` §3 Q19、Q20]
- 恢復會籍時依未結束場次的生效發布版本恢復仍保留的指派、姓名及原清單進度，通知本人。草稿換人不影響結果，已發布換人不復原，編輯委派不自動恢復。[`spec.md` §3 Q22]
- 以會籍失效時刻刪除未開始的不可服事時段，截短進行中者，保留已發生期間供歷史補登使用。恢復會籍不復原已刪或截短的部分。[`spec.md` §3 Q34]
- 實際寄送及每次重試前重驗會籍，失效時停止可取消的投遞，原事件記「未寄送（會籍失效）」，不再重試。已交付外部郵件服務者保留實際結果，不保證撤回。[`spec.md` §3 Q23]
- 結束前發布有範本的新指派時建立個人清單，範本更新不覆寫既有清單。草稿換回、已發布換人與取消後恢復依 `spec.md` §3 Q5 區分。
- 結束前發布移除指派，通知會籍仍有效的原服事者解除安排，排除被移除的清單連結。只刪除該筆清單及勾選，保留異動稽核。[`spec.md` §3 Q12]

以上是產品流程決定，不代表既有 API 已實作或通知服務具備該模板、深連結及重送政策。

## Spec 應定義的新契約

- hhc-web 呼叫 operations-api 的 Operations API；不在 browser 直接呼叫 `/priv/notifications/*`。
- operations-api 擁有既有 Meeting／Occurrence 及新增服事指派／checklist 的存取授權、發布狀態及通知觸發決定；內部通知服務只負責傳送。
- 每次事件對每位收件者冪等投遞。適用的失敗由系統自動重試，無手動重試。管理頁預設顯示最新事件，可展開歷次原因、時間、收件者及各自的處理中／已送出／失敗／未寄送（會籍失效）狀態。[`spec.md` §3 Q6、§4.1]
- 個人清單限具有效會籍的指派本人存取。編輯者可維護範本，不能查看他人的勾選進度。[`spec.md` §4.1]
- Email 收件人由服事 domain 依被指派會員的可用帳戶 Email 選取，並依平台通知 eligibility / consent 規則處理；通知內容不暴露其他服事者的 checklist 個人連結。
- operations-api 需發布 OpenAPI 與錯誤／狀態契約；實際與 notification-api 串接需在後端專案落地並驗證。

## 未知與未讀完範圍

- 未檢查 operations-api、notification-api、account-api 後端 source、schema、部署及實際投遞；無法確認 API、Email template、delivery status 或會員 Email eligibility 現況。
- 正式模板、深連結 URL、投遞前重驗資格、停止投遞、狀態來源與自動重試上限仍須核對服務契約。
- 未讀通知設計及 service catalog 的其他章節；引用僅代表指定段落可見的邊界。
