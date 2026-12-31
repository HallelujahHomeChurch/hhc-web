/**
 * 由 docs/work/ministry-schedule/openapi-draft.yaml 以 openapi-typescript 7.10.1 產生，請勿手改。
 * 草案尚未經 Operations 審查。正式契約併入 operations-client 後，刪除本檔並改用該套件的型別。
 */

export interface paths {
    "/api/operations/ministry/me/access": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 取得登入者的服事表權限
         * @description 只供畫面決定顯示內容，不取代各端點的授權。沒有權限時仍回 200，各值為 false。
         */
        get: operations["getMyMinistryAccess"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/operations/ministry/schedules": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 查詢已發布的服事安排
         * @description 只回生效中的發布版本，依開始時間排序。草稿、待發布變更及已取消場次一律不回傳，
         *     也不透露其存在。mineOnly 由服務端以登入者比對，不接受指定其他會員。
         */
        get: operations["listPublishedMinistrySchedules"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/operations/ministry/meetings/{meetingId}/positions": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                meetingId: components["parameters"]["MeetingId"];
            };
            cookie?: never;
        };
        /** 列出聚會目前可選用的服事崗位 */
        get: operations["listMinistryPositions"];
        put?: never;
        /**
         * 新增服事崗位
         * @description 名稱去除首尾空白後，在同一聚會的有效崗位中須唯一。重複時回 409。
         */
        post: operations["createMinistryPosition"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/operations/ministry/member-candidates": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 依姓名搜尋可指派的會員
         * @description 只列目前具有效台北會籍者。回應不含 Email 與完整手機。
         *     maskedPhoneSuffix 與 memberShortCode 只在同名同組時回傳。
         *     同名判斷以全部符合條件者為準，不以目前頁面為準。
         */
        get: operations["searchMinistryMemberCandidates"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/operations/ministry/manage/schedules": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 查詢管理用場次清單
         * @description 從聚會場次查起，包含尚未排班與已取消的場次。查詢不會建立草稿。已取消場次只在未指定 status 時列出。
         */
        get: operations["listManagedMinistrySchedules"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/operations/ministry/manage/occurrences/{occurrenceId}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 不透明字串，須先做 URL 編碼。 */
                occurrenceId: components["parameters"]["OccurrenceId"];
            };
            cookie?: never;
        };
        /** 取得單一場次的草稿與發布版本 */
        get: operations["getManagedMinistryArrangement"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/operations/ministry/manage/occurrences/{occurrenceId}/draft": {
        parameters: {
            query?: never;
            header: {
                /** @description 管理端回傳的 version。從未排班的場次為 "0"。缺少時回 428，過期回 412。 */
                "If-Match": components["parameters"]["IfMatch"];
            };
            path: {
                /** @description 不透明字串，須先做 URL 編碼。 */
                occurrenceId: components["parameters"]["OccurrenceId"];
            };
            cookie?: never;
        };
        get?: never;
        /**
         * 儲存整份共用草稿
         * @description 以完整內容取代草稿，不寄通知，會員看不到。positions 可以是空陣列，
         *     已選崗位在草稿中可以暫時沒有人，但發布時每個崗位至少一人。
         *     內容與生效發布版本相同時清除變更草稿，回應中的 draft 為 null。
         *     撞期列為 warning，仍可儲存。新增或換入的會員有不可服事重疊或沒有有效會籍時拒絕。
         *     第一版不接受已結束場次。
         */
        put: operations["saveMinistryDraft"];
        post?: never;
        /**
         * 刪除首次草稿或放棄變更
         * @description 有生效發布版本時回到該版本，否則回到尚未排班。版本號仍會增加，避免舊畫面復原草稿。
         */
        delete: operations["deleteMinistryDraft"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/operations/ministry/manage/publication-preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 預覽發布內容並取得操作識別
         * @description 比對草稿與生效發布版本，不發布、不寄信、不改動草稿。
         *     服務端產生 operationId 並保存 30 分鐘，因此前端在送出發布前就有可回查的識別。
         *     同一編輯者對同一場次再次預覽時，先前尚未送出的操作立即作廢，
         *     之後即使延遲抵達也會被拒絕。這就是 Q48「確定未受理且不會再生效」的判定方式。
         *     30 分鐘比照現有 Operations 批次授權的預覽期限。
         *     第一版一次只接受一場，批次發布時放寬 maxItems。
         */
        post: operations["previewMinistryPublication"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/operations/ministry/manage/occurrences/{occurrenceId}/publish": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 不透明字串，須先做 URL 編碼。 */
                occurrenceId: components["parameters"]["OccurrenceId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 確認並發布單一場次
         * @description Idempotency-Key 必須等於預覽取得的 operationId。相同鍵與相同內容回原操作結果，不重複發布。
         *     發布前重新檢查權限、版本、場次時間、會籍、不可服事時段及實際通知對象。
         *     與預覽不同時回 409 repreview_required，場次與草稿不變。
         *     發布版本、指派差異、稽核與通知意圖在同一交易內寫入。
         *     通知投遞失敗不影響發布結果。
         */
        post: operations["publishMinistryArrangement"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/operations/ministry/manage/publications/{operationId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 回查發布結果
         * @description 只讀，不會觸發發布。本教會所有有效編輯者都可查詢，每次重新檢查權限。
         */
        get: operations["getMinistryPublication"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        OccurrenceId: string;
        /** @description 該場安排的版本。每次儲存、刪除草稿或發布都增加，不重複使用。 */
        Version: number;
        Meta: {
            requestId: string;
        };
        PagedMeta: {
            requestId: string;
            pagination: {
                page: number;
                pageSize: number;
                totalItems: number;
                totalPages: number;
            };
        };
        ErrorEnvelope: {
            data: null;
            meta: components["schemas"]["Meta"];
            error: {
                /** @description 穩定代碼。前端依代碼選擇翻譯文案，不直接顯示 message。 */
                code: string;
                message: string;
                details?: {
                    fields?: {
                        path: string;
                        code: string;
                        message: string;
                    }[];
                    issues?: components["schemas"]["ArrangementIssue"][];
                    reasons?: components["schemas"]["RepreviewReason"][];
                };
            };
        };
        MinistryAccess: {
            /** @description 具有效台北會籍，可查看已發布安排。 */
            canRead: boolean;
            /** @description 可排班與發布。首批啟用期間受委派編輯者為 false。 */
            canEdit: boolean;
            /** @description 台北家教會管理者，可委派編輯者。 */
            canDelegate: boolean;
        };
        Occurrence: {
            occurrenceId: components["schemas"]["OccurrenceId"];
            /** Format: uuid */
            meetingId: string;
            meetingName: string;
            /** Format: date-time */
            startsAt: string;
            /** Format: date-time */
            endsAt: string;
        };
        ManagedOccurrence: {
            occurrenceId: components["schemas"]["OccurrenceId"];
            /** Format: uuid */
            meetingId: string;
            meetingName: string;
            /** Format: date-time */
            startsAt: string;
            /** Format: date-time */
            endsAt: string;
            /** @description true 時只能查看，不能儲存草稿或發布。 */
            cancelled: boolean;
        };
        PublishedSchedule: {
            occurrence: components["schemas"]["Occurrence"];
            /** @description 空陣列表示已發布無崗位。mineOnly 時只列本人擔任的崗位。 */
            positions: {
                /** Format: uuid */
                positionId: string;
                /** @description 未結束場次為目前名稱，已結束場次為當時名稱。 */
                name: string;
                servants: components["schemas"]["PublicServant"][];
            }[];
        };
        /** @description 會員端看到的服事者。不含會員識別與會籍狀態。 */
        PublicServant: {
            /** @constant */
            status: "assigned";
            displayName: string;
            isMe: boolean;
        } | {
            /** @constant */
            status: "to_be_rearranged";
            /** @constant */
            isMe: false;
        } | {
            /** @constant */
            status: "deleted_member";
            /** @constant */
            isMe: false;
        };
        Position: {
            /** Format: uuid */
            positionId: string;
            /** Format: uuid */
            meetingId: string;
            name: string;
            version: number;
        };
        MemberCandidate: {
            /** Format: uuid */
            memberId: string;
            displayName: string;
            /** @description 編輯者有權查看的小家或小組。 */
            groupNames: string[];
            maskedPhoneSuffix?: string;
            memberShortCode?: string;
            selectable: boolean;
            /**
             * @description selectable 為 false 時必填。
             * @enum {string}
             */
            unselectableReason?: "member_unavailable" | "identity_ambiguous";
        };
        ManagedMember: {
            /** Format: uuid */
            memberId: string;
            displayName: string;
            /** @description false 時管理頁標示「會籍已失效」。 */
            membershipActive: boolean;
        };
        EditorRef: {
            displayName: string;
        };
        /**
         * @description 五種互斥狀態，對應尚未排班、草稿、已發布、有待發布變更、已發布（無崗位）。
         * @enum {string}
         */
        ArrangementStatus: "unscheduled" | "draft" | "published" | "pending_changes" | "published_empty";
        ManagedScheduleSummary: {
            occurrence: components["schemas"]["ManagedOccurrence"];
            version: components["schemas"]["Version"];
            status: components["schemas"]["ArrangementStatus"];
            publicationPending: boolean;
            blockingCount: number;
            warningCount: number;
        };
        ManagedPosition: {
            /** Format: uuid */
            positionId: string;
            name: string;
            /** @description true 時管理頁標示「崗位已刪除」。 */
            deleted: boolean;
            members: components["schemas"]["ManagedMember"][];
        };
        ManagedArrangement: {
            occurrence: components["schemas"]["ManagedOccurrence"];
            version: components["schemas"]["Version"];
            status: components["schemas"]["ArrangementStatus"];
            /** @description 已受理的發布尚無結果。true 時拒絕草稿寫入、刪除及發布。 */
            publicationPending: boolean;
            /** @description 生效中的發布版本。從未發布，或取消後恢復尚未重新發布時為 null。 */
            published: {
                revision: number;
                /** Format: date-time */
                publishedAt: string;
                publishedBy: components["schemas"]["EditorRef"];
                positions: components["schemas"]["ManagedPosition"][];
            } | null;
            draft: {
                /** Format: date-time */
                updatedAt: string;
                updatedBy: components["schemas"]["EditorRef"];
                positions: components["schemas"]["ManagedPosition"][];
            } | null;
            issues: components["schemas"]["ArrangementIssue"][];
        };
        DraftInput: {
            /** @description 同一 positionId 只能出現一次。 */
            positions: {
                /** Format: uuid */
                positionId: string;
                /** @description 同一會員重複時回 409 duplicate_assignment。 */
                memberIds: string[];
            }[];
        };
        ArrangementIssue: {
            /** @enum {string} */
            severity: "blocking" | "warning";
            /**
             * @description servant_time_conflict 一律為 warning。member_unavailable 與 membership_inactive
             *     對新指派為 blocking，對未變更的已發布指派為 warning。其餘均為 blocking。
             * @enum {string}
             */
            code: "servant_time_conflict" | "member_unavailable" | "membership_inactive" | "identity_ambiguous" | "position_empty" | "position_deleted";
            /** Format: uuid */
            positionId?: string;
            /** Format: uuid */
            memberId?: string;
            /** @description 只在 servant_time_conflict 時提供。 */
            conflictingAssignment?: {
                meetingName: string;
                /** Format: date-time */
                startsAt: string;
                /** Format: date-time */
                endsAt: string;
                positionName: string;
                /** @enum {string} */
                state: "draft" | "published";
            };
        };
        PublicationPreview: {
            /**
             * Format: uuid
             * @description 發布時作為 Idempotency-Key，也用於回查。
             */
            operationId: string;
            /** Format: date-time */
            expiresAt: string;
            items: {
                occurrenceId: components["schemas"]["OccurrenceId"];
                /** Format: uuid */
                previewId: string;
                version: components["schemas"]["Version"];
                /** @description 有 blocking 項目時為 false。 */
                publishable: boolean;
                changes: {
                    /** Format: uuid */
                    positionId: string;
                    positionName: string;
                    added: components["schemas"]["ManagedMember"][];
                    removed: components["schemas"]["ManagedMember"][];
                }[];
                issues: components["schemas"]["ArrangementIssue"][];
                /** @description 預計收到 Email 的會員，已依人合併。寄送前仍會重驗會籍。 */
                notifyMembers: components["schemas"]["ManagedMember"][];
            }[];
        };
        /** @enum {string} */
        RepreviewReason: "preview_expired" | "preview_superseded" | "occurrence_time_changed" | "occurrence_ended" | "membership_changed" | "availability_changed" | "position_changed" | "recipients_changed";
        PublicationOperationEnvelope: {
            data: components["schemas"]["PublicationOperation"];
            meta: components["schemas"]["Meta"];
            error: null;
        };
        PublicationOperation: {
            /** Format: uuid */
            operationId: string;
            createdBy: components["schemas"]["EditorRef"];
            /**
             * Format: date-time
             * @description 服務端受理發布的時間。尚未收到時為 null。
             */
            submittedAt: string | null;
            items: {
                occurrenceId: components["schemas"]["OccurrenceId"];
                /**
                 * @description - awaiting_confirmation：只完成預覽，服務端沒有收到發布。重新預覽即可安全重試。
                 *     - processing：已受理，結果未明，該場鎖定。
                 *     - published：已發布。
                 *     - failed：確定失敗，草稿保留。
                 *     - repreview_required：未發布，須重新預覽。
                 *     - not_accepted：未受理且已作廢，不會再生效。
                 * @enum {string}
                 */
                status: "awaiting_confirmation" | "processing" | "published" | "failed" | "repreview_required" | "not_accepted";
                /** @description 只在 published 時提供。 */
                publishedRevision?: number;
                version?: components["schemas"]["Version"];
                reasons?: components["schemas"]["RepreviewReason"][];
                issues?: components["schemas"]["ArrangementIssue"][];
            }[];
        };
    };
    responses: {
        /** @description 場次目前的管理資料 */
        ManagedArrangement: {
            headers: {
                /** @description 與 version 相同，供下次 If-Match 使用。 */
                ETag?: string;
                [name: string]: unknown;
            };
            content: {
                "application/json": {
                    data: components["schemas"]["ManagedArrangement"];
                    meta: components["schemas"]["Meta"];
                    error: null;
                };
            };
        };
        /** @description 發布操作的目前結果 */
        PublicationResult: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["PublicationOperationEnvelope"];
            };
        };
        /** @description 請求格式錯誤，代碼 bad_request */
        BadRequest: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["ErrorEnvelope"];
            };
        };
        /** @description 未登入或登入失效，代碼 unauthenticated */
        Unauthenticated: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["ErrorEnvelope"];
            };
        };
        /** @description 沒有有效台北會籍或編輯權，代碼 forbidden */
        Forbidden: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["ErrorEnvelope"];
            };
        };
        /** @description 資源不存在，或不屬於登入者可知的範圍，代碼 not_found */
        NotFound: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["ErrorEnvelope"];
            };
        };
        /**
         * @description 業務狀態衝突。代碼：
         *     - conflict：名稱重複等一般衝突
         *     - duplicate_assignment：同一崗位重複指派同一人
         *     - assignment_not_allowed：會員沒有有效會籍、有不可服事重疊或無法辨識
         *     - occurrence_cancelled：場次已取消
         *     - occurrence_ended：場次已結束，第一版不支援
         *     - no_draft：沒有可預覽或刪除的草稿
         *     - publication_pending：該場有結果未明的發布
         *     - publication_blocked：仍有阻擋項目
         *     - repreview_required：內容與預覽不同、預覽過期或已作廢
         *     - idempotency_conflict：同一鍵對應不同內容
         */
        Conflict: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["ErrorEnvelope"];
            };
        };
        /** @description 版本已過期，代碼 precondition_failed。須重新載入，不自動覆寫。 */
        PreconditionFailed: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["ErrorEnvelope"];
            };
        };
        /** @description 缺少 If-Match，代碼 precondition_required */
        PreconditionRequired: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["ErrorEnvelope"];
            };
        };
        /** @description 欄位內容不符規則，代碼 validation_failed，details.fields 指出欄位 */
        ValidationFailed: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["ErrorEnvelope"];
            };
        };
        /** @description 必要服務暫時不可用，代碼 dependency_unavailable。不得顯示成查無資料。 */
        DependencyUnavailable: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["ErrorEnvelope"];
            };
        };
    };
    parameters: {
        MeetingId: string;
        MeetingIdFilter: string;
        /** @description 不透明字串，須先做 URL 編碼。 */
        OccurrenceId: components["schemas"]["OccurrenceId"];
        /** @description 範圍起點，包含。畫面以台北時間換算。 */
        From: string;
        /** @description 範圍終點，不包含。與 from 相距最多 62 天，超過回 422。 */
        To: string;
        Page: number;
        PageSize: number;
        /** @description 管理端回傳的 version。從未排班的場次為 "0"。缺少時回 428，過期回 412。 */
        IfMatch: string;
        IdempotencyKey: string;
    };
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    getMyMinistryAccess: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 目前權限 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["MinistryAccess"];
                        meta: components["schemas"]["Meta"];
                        error: null;
                    };
                };
            };
            401: components["responses"]["Unauthenticated"];
            503: components["responses"]["DependencyUnavailable"];
        };
    };
    listPublishedMinistrySchedules: {
        parameters: {
            query: {
                /** @description 範圍起點，包含。畫面以台北時間換算。 */
                from: components["parameters"]["From"];
                /** @description 範圍終點，不包含。與 from 相距最多 62 天，超過回 422。 */
                to: components["parameters"]["To"];
                meetingId?: components["parameters"]["MeetingIdFilter"];
                /** @description list 依開始時間落在範圍內查詢。calendar 依場次與範圍有交集查詢，跨日場次只回一筆。 */
                view?: "list" | "calendar";
                mineOnly?: boolean;
                page?: components["parameters"]["Page"];
                pageSize?: components["parameters"]["PageSize"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 已發布安排 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["PublishedSchedule"][];
                        meta: components["schemas"]["PagedMeta"];
                        error: null;
                    };
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthenticated"];
            403: components["responses"]["Forbidden"];
            422: components["responses"]["ValidationFailed"];
            503: components["responses"]["DependencyUnavailable"];
        };
    };
    listMinistryPositions: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                meetingId: components["parameters"]["MeetingId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 有效崗位，不含已刪除者 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["Position"][];
                        meta: components["schemas"]["Meta"];
                        error: null;
                    };
                };
            };
            401: components["responses"]["Unauthenticated"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            503: components["responses"]["DependencyUnavailable"];
        };
    };
    createMinistryPosition: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                meetingId: components["parameters"]["MeetingId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    name: string;
                };
            };
        };
        responses: {
            /** @description 已建立 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["Position"];
                        meta: components["schemas"]["Meta"];
                        error: null;
                    };
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthenticated"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
            422: components["responses"]["ValidationFailed"];
            503: components["responses"]["DependencyUnavailable"];
        };
    };
    searchMinistryMemberCandidates: {
        parameters: {
            query: {
                q: string;
                /** @description 要排班的場次，用來檢查不可服事與撞期。第一版只接受未結束場次，已結束回 409。 */
                occurrenceId: components["schemas"]["OccurrenceId"];
                page?: components["parameters"]["Page"];
                pageSize?: components["parameters"]["PageSize"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 候選會員 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["MemberCandidate"][];
                        meta: components["schemas"]["PagedMeta"];
                        error: null;
                    };
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthenticated"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
            422: components["responses"]["ValidationFailed"];
            503: components["responses"]["DependencyUnavailable"];
        };
    };
    listManagedMinistrySchedules: {
        parameters: {
            query: {
                /** @description 範圍起點，包含。畫面以台北時間換算。 */
                from: components["parameters"]["From"];
                /** @description 範圍終點，不包含。與 from 相距最多 62 天，超過回 422。 */
                to: components["parameters"]["To"];
                meetingId?: components["parameters"]["MeetingIdFilter"];
                status?: components["schemas"]["ArrangementStatus"];
                page?: components["parameters"]["Page"];
                pageSize?: components["parameters"]["PageSize"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 場次摘要 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["ManagedScheduleSummary"][];
                        meta: components["schemas"]["PagedMeta"];
                        error: null;
                    };
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthenticated"];
            403: components["responses"]["Forbidden"];
            422: components["responses"]["ValidationFailed"];
            503: components["responses"]["DependencyUnavailable"];
        };
    };
    getManagedMinistryArrangement: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 不透明字串，須先做 URL 編碼。 */
                occurrenceId: components["parameters"]["OccurrenceId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: components["responses"]["ManagedArrangement"];
            401: components["responses"]["Unauthenticated"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            503: components["responses"]["DependencyUnavailable"];
        };
    };
    saveMinistryDraft: {
        parameters: {
            query?: never;
            header: {
                /** @description 管理端回傳的 version。從未排班的場次為 "0"。缺少時回 428，過期回 412。 */
                "If-Match": components["parameters"]["IfMatch"];
            };
            path: {
                /** @description 不透明字串，須先做 URL 編碼。 */
                occurrenceId: components["parameters"]["OccurrenceId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DraftInput"];
            };
        };
        responses: {
            200: components["responses"]["ManagedArrangement"];
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthenticated"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
            412: components["responses"]["PreconditionFailed"];
            422: components["responses"]["ValidationFailed"];
            428: components["responses"]["PreconditionRequired"];
            503: components["responses"]["DependencyUnavailable"];
        };
    };
    deleteMinistryDraft: {
        parameters: {
            query?: never;
            header: {
                /** @description 管理端回傳的 version。從未排班的場次為 "0"。缺少時回 428，過期回 412。 */
                "If-Match": components["parameters"]["IfMatch"];
            };
            path: {
                /** @description 不透明字串，須先做 URL 編碼。 */
                occurrenceId: components["parameters"]["OccurrenceId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: components["responses"]["ManagedArrangement"];
            401: components["responses"]["Unauthenticated"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
            412: components["responses"]["PreconditionFailed"];
            428: components["responses"]["PreconditionRequired"];
            503: components["responses"]["DependencyUnavailable"];
        };
    };
    previewMinistryPublication: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    items: {
                        occurrenceId: components["schemas"]["OccurrenceId"];
                        version: components["schemas"]["Version"];
                    }[];
                };
            };
        };
        responses: {
            /** @description 預覽結果。有阻擋項目時仍回 200，publishable 為 false。 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["PublicationPreview"];
                        meta: components["schemas"]["Meta"];
                        error: null;
                    };
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthenticated"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
            412: components["responses"]["PreconditionFailed"];
            422: components["responses"]["ValidationFailed"];
            503: components["responses"]["DependencyUnavailable"];
        };
    };
    publishMinistryArrangement: {
        parameters: {
            query?: never;
            header: {
                /** @description 管理端回傳的 version。從未排班的場次為 "0"。缺少時回 428，過期回 412。 */
                "If-Match": components["parameters"]["IfMatch"];
                /** @description 預覽回傳的 operationId。 */
                "Idempotency-Key": string;
            };
            path: {
                /** @description 不透明字串，須先做 URL 編碼。 */
                occurrenceId: components["parameters"]["OccurrenceId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    previewId: string;
                };
            };
        };
        responses: {
            200: components["responses"]["PublicationResult"];
            /** @description 已受理但尚未完成。以 operationId 回查，不要重新發布。 */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublicationOperationEnvelope"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthenticated"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
            412: components["responses"]["PreconditionFailed"];
            422: components["responses"]["ValidationFailed"];
            428: components["responses"]["PreconditionRequired"];
            503: components["responses"]["DependencyUnavailable"];
        };
    };
    getMinistryPublication: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                operationId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: components["responses"]["PublicationResult"];
            401: components["responses"]["Unauthenticated"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            503: components["responses"]["DependencyUnavailable"];
        };
    };
}
