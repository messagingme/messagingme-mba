// GÉNÉRÉ par `npm run sdk:contrat` depuis `sdk/openapi.json` (openapi-typescript) : ne pas modifier à la main.
// `tests/sdk-contrat.test.ts` le régénère et exige l'égalité.
export interface paths {
    "/v1/conversations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Lists conversations, most recent first, page by page.
         * @description Requires the conversations:read scope.
         */
        get: operations["listConversations"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/conversations/{conversationId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Reads a conversation: the contact, who handles it, the 24-hour window.
         * @description Requires the conversations:read scope.
         */
        get: operations["getConversation"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/conversations/{conversationId}/messages": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * A conversation’s messages, most recent first, page by page.
         * @description Requires the conversations:read scope.
         */
        get: operations["listConversationMessages"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/messages/{messageId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Reads a message by its ID.
         * @description Requires the conversations:read scope.
         */
        get: operations["getMessage"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/messages/{messageId}/media": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Downloads the file of a received message.
         * @description Requires the conversations:read scope.
         */
        get: operations["getMessageMedia"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/contacts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Creates or updates a record.
         * @description Requires the contacts:write scope.
         */
        post: operations["upsertContact"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/contacts/batch": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Creates or updates up to 50 records in one call.
         * @description Requires the contacts:write scope.
         */
        post: operations["upsertContacts"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/contacts/{contactId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Reads a record.
         * @description Requires the contacts:read scope.
         */
        get: operations["getContact"];
        put?: never;
        post?: never;
        /**
         * Erases a record for good (GDPR), within the plan’s daily limit.
         * @description Requires the contacts:admin scope.
         */
        delete: operations["deleteContact"];
        options?: never;
        head?: never;
        /**
         * Updates a record’s fields, tags, consent or external id.
         * @description Requires the contacts:write scope.
         */
        patch: operations["updateContact"];
        trace?: never;
    };
    "/v1/contacts/search": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Finds a record by phone, BSUID or external id.
         * @description Requires the contacts:read scope.
         */
        post: operations["searchContact"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/fields": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Lists the custom fields: the keys to use in fields.
         * @description Requires the contacts:read scope.
         */
        get: operations["listFields"];
        put?: never;
        /**
         * Creates a custom field; its key comes from the label.
         * @description Requires the contacts:admin scope.
         */
        post: operations["createField"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/messages": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Sends a message in Meta’s format: image, document, location, buttons, list, link button.
         * @description Requires the sends:create scope.
         */
        post: operations["sendMessage"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/messages/whatsapp": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Sends a WhatsApp text right away to an existing record.
         * @description Requires the sends:create scope.
         */
        post: operations["sendWhatsappText"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/messages/rcs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Sends an RCS text right away to an existing record.
         * @description Requires the sends:create scope.
         */
        post: operations["sendRcsText"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/sends": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Starts an asynchronous, idempotent send to 1 to 50 recipients.
         * @description Requires the sends:create scope.
         */
        post: operations["createSend"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/sends/{sendId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Reads the state and results of a send.
         * @description Requires the sends:create scope.
         */
        get: operations["getSend"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/message-budget": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Reads the monthly WhatsApp message budget (excluding VAT) and what this month has used.
         * @description Requires the sends:create scope.
         */
        get: operations["getMessageBudget"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Sets a first monthly WhatsApp message budget, or lowers it; only an administrator raises or removes it.
         * @description Requires the sends:create scope.
         */
        patch: operations["setMessageBudget"];
        trace?: never;
    };
    "/v1/templates": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Lists the approved, sendable WhatsApp templates.
         * @description Requires the sends:create scope.
         */
        get: operations["listTemplates"];
        put?: never;
        /**
         * Creates a template in Meta’s format and submits it for review.
         * @description Requires the templates:write scope.
         */
        post: operations["createTemplate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/templates/{name}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Reads a template’s status at Meta, language by language.
         * @description Requires the templates:write scope.
         */
        get: operations["getTemplateStatus"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Marks or unmarks a template as "one document per recipient", without sending anything to Meta.
         * @description Requires the templates:write scope.
         */
        patch: operations["setTemplatePerRecipientDocument"];
        trace?: never;
    };
    "/v1/scenarios": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Lists the published scenarios and their opening message.
         * @description Requires the sends:create scope.
         */
        get: operations["listScenarios"];
        put?: never;
        /**
         * Creates a scenario from a recipe and publishes it at once.
         * @description Requires the scenarios:write scope.
         */
        post: operations["createScenario"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/scenarios/{scenarioId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Reads a scenario as a recipe, with the fingerprint that guards its replacement.
         * @description Requires the scenarios:write scope.
         */
        get: operations["getScenario"];
        /**
         * Replaces a scenario created through the API and publishes it at once.
         * @description Requires the scenarios:write scope.
         */
        put: operations["replaceScenario"];
        post?: never;
        /**
         * Deletes a scenario created through the API, if nothing uses it any more.
         * @description Requires the scenarios:write scope.
         */
        delete: operations["deleteScenario"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/webhooks": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Lists the endpoints, the plan limit and the available types.
         * @description Requires the webhooks:write scope.
         */
        get: operations["listWebhooks"];
        put?: never;
        /**
         * Registers an endpoint and returns its secret, only once.
         * @description Requires the webhooks:write scope.
         */
        post: operations["createWebhook"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/webhooks/{webhookId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Reads an endpoint and the state of its deliveries.
         * @description Requires the webhooks:write scope.
         */
        get: operations["getWebhook"];
        put?: never;
        post?: never;
        /**
         * Deletes an endpoint.
         * @description Requires the webhooks:write scope.
         */
        delete: operations["deleteWebhook"];
        options?: never;
        head?: never;
        /**
         * Changes the types, the description, or pauses the endpoint.
         * @description Requires the webhooks:write scope.
         */
        patch: operations["updateWebhook"];
        trace?: never;
    };
    "/v1/webhooks/{webhookId}/rotate-secret": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Rotates the secret; the old one still signs for 24 h.
         * @description Requires the webhooks:write scope.
         */
        post: operations["rotateWebhookSecret"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/webhooks/{webhookId}/test": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Sends a signed test event and returns the app’s answer.
         * @description Requires the webhooks:write scope.
         */
        post: operations["testWebhook"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/webhooks/{webhookId}/deliveries": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Reads an endpoint’s log, most recent first.
         * @description Requires the webhooks:write scope.
         */
        get: operations["listWebhookDeliveries"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/webhooks/deliveries/{deliveryId}/replay": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Replays a finished delivery, with the same body.
         * @description Requires the webhooks:write scope.
         */
        post: operations["replayWebhookDelivery"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/webhooks/{webhookId}/replay-failures": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Replays the failed deliveries since a date.
         * @description Requires the webhooks:write scope.
         */
        post: operations["replayWebhookFailures"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/rcs-messages": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Lists the RCS messages of the library.
         * @description Requires the sends:create scope.
         */
        get: operations["listRcsMessages"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/clients": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Lists an agency’s clients: plan, number, AI and credit line. Send a client’s id as X-Client-Id on any other route to work in its workspace.
         * @description Requires the clients:manage scope.
         */
        get: operations["listClients"];
        put?: never;
        /**
         * Creates a client’s workspace, on the Free plan, at no cost.
         * @description Requires the clients:manage scope.
         */
        post: operations["createClient"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export interface webhooks {
    "message.received": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * A contact sent a message (WhatsApp or RCS).
         * @description Sent to every webhook endpoint subscribed to this type. Signed per Standard Webhooks.
         */
        post: {
            parameters: {
                query?: never;
                header: {
                    /** @description The event id (evt_…), stable across retries. */
                    "webhook-id": string;
                    /** @description Unix time in seconds; reject a timestamp more than 5 minutes away. */
                    "webhook-timestamp": string;
                    /** @description v1,<base64 HMAC-SHA256 of id.timestamp.body>, keyed with the base64-decoded part of the secret after whsec_; during a rotation, two signatures separated by a space. */
                    "webhook-signature": string;
                };
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        /** @description evt_ followed by 32 hex characters; stable across retries and replays. Also sent in webhook-id. */
                        id: string;
                        /** @constant */
                        type: "message.received";
                        /** @description ISO 8601 date-time */
                        created_at: string;
                        /** @description The workspace (tenant) ID. */
                        workspace_id: string;
                        data: {
                            contact: {
                                id: string;
                                phone: string | null;
                                name: string | null;
                                external_id: string | null;
                                opted_out: {
                                    whatsapp: boolean;
                                    rcs: boolean;
                                };
                                conversation_url: string | null;
                            };
                            /** @enum {string} */
                            channel: "whatsapp" | "rcs";
                            message_id: string | null;
                            message_type: string | null;
                            text: string | null;
                            transcription: string | null;
                            button: string | null;
                            /** @description The Click-to-WhatsApp ad this message comes from, on the first message after the click only. From the Solo plan; always null on Free. */
                            referral: {
                                /** @description The Meta ID of the ad or post. */
                                source_id: string;
                                /** @description ad or post. */
                                source_type: string | null;
                                source_url: string | null;
                                headline: string | null;
                                /** @description Meta’s click ID, null when Meta does not send it. */
                                ctwa_clid: string | null;
                            } | null;
                        };
                    };
                };
            };
            responses: {
                /** @description Acknowledged. Anything else is retried for 24 hours. */
                "2XX": {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "message.sent_from_phone": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Someone on your side replied from the WhatsApp Business app on their phone (numbers kept in the app, also called coexistence). The app’s automatic greeting and away messages come in the same form. From the Solo plan; subscribe to it explicitly.
         * @description Sent to every webhook endpoint subscribed to this type. Signed per Standard Webhooks.
         */
        post: {
            parameters: {
                query?: never;
                header: {
                    /** @description The event id (evt_…), stable across retries. */
                    "webhook-id": string;
                    /** @description Unix time in seconds; reject a timestamp more than 5 minutes away. */
                    "webhook-timestamp": string;
                    /** @description v1,<base64 HMAC-SHA256 of id.timestamp.body>, keyed with the base64-decoded part of the secret after whsec_; during a rotation, two signatures separated by a space. */
                    "webhook-signature": string;
                };
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        /** @description evt_ followed by 32 hex characters; stable across retries and replays. Also sent in webhook-id. */
                        id: string;
                        /** @constant */
                        type: "message.sent_from_phone";
                        /** @description ISO 8601 date-time */
                        created_at: string;
                        /** @description The workspace (tenant) ID. */
                        workspace_id: string;
                        data: {
                            contact: {
                                id: string;
                                phone: string | null;
                                name: string | null;
                                external_id: string | null;
                                opted_out: {
                                    whatsapp: boolean;
                                    rcs: boolean;
                                };
                                conversation_url: string | null;
                            };
                            conversation_id: string | null;
                            /** @constant */
                            channel: "whatsapp";
                            message_id: string;
                            /** @description Meta’s message type: text, image, audio, document… */
                            message_type: string;
                            /** @description The text, or the caption of a media; null otherwise. The media itself is not sent. */
                            text: string | null;
                        };
                    };
                };
            };
            responses: {
                /** @description Acknowledged. Anything else is retried for 24 hours. */
                "2XX": {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "message.delivered": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * A message we sent was delivered.
         * @description Sent to every webhook endpoint subscribed to this type. Signed per Standard Webhooks.
         */
        post: {
            parameters: {
                query?: never;
                header: {
                    /** @description The event id (evt_…), stable across retries. */
                    "webhook-id": string;
                    /** @description Unix time in seconds; reject a timestamp more than 5 minutes away. */
                    "webhook-timestamp": string;
                    /** @description v1,<base64 HMAC-SHA256 of id.timestamp.body>, keyed with the base64-decoded part of the secret after whsec_; during a rotation, two signatures separated by a space. */
                    "webhook-signature": string;
                };
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        /** @description evt_ followed by 32 hex characters; stable across retries and replays. Also sent in webhook-id. */
                        id: string;
                        /** @constant */
                        type: "message.delivered";
                        /** @description ISO 8601 date-time */
                        created_at: string;
                        /** @description The workspace (tenant) ID. */
                        workspace_id: string;
                        data: {
                            contact: {
                                id: string;
                                phone: string | null;
                                name: string | null;
                                external_id: string | null;
                                opted_out: {
                                    whatsapp: boolean;
                                    rcs: boolean;
                                };
                                conversation_url: string | null;
                            };
                            /** @enum {string} */
                            channel: "whatsapp" | "rcs";
                            message_id: string | null;
                            origin: string | null;
                            send_id: string | null;
                        };
                    };
                };
            };
            responses: {
                /** @description Acknowledged. Anything else is retried for 24 hours. */
                "2XX": {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "message.read": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * A message we sent was read.
         * @description Sent to every webhook endpoint subscribed to this type. Signed per Standard Webhooks.
         */
        post: {
            parameters: {
                query?: never;
                header: {
                    /** @description The event id (evt_…), stable across retries. */
                    "webhook-id": string;
                    /** @description Unix time in seconds; reject a timestamp more than 5 minutes away. */
                    "webhook-timestamp": string;
                    /** @description v1,<base64 HMAC-SHA256 of id.timestamp.body>, keyed with the base64-decoded part of the secret after whsec_; during a rotation, two signatures separated by a space. */
                    "webhook-signature": string;
                };
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        /** @description evt_ followed by 32 hex characters; stable across retries and replays. Also sent in webhook-id. */
                        id: string;
                        /** @constant */
                        type: "message.read";
                        /** @description ISO 8601 date-time */
                        created_at: string;
                        /** @description The workspace (tenant) ID. */
                        workspace_id: string;
                        data: {
                            contact: {
                                id: string;
                                phone: string | null;
                                name: string | null;
                                external_id: string | null;
                                opted_out: {
                                    whatsapp: boolean;
                                    rcs: boolean;
                                };
                                conversation_url: string | null;
                            };
                            /** @enum {string} */
                            channel: "whatsapp" | "rcs";
                            message_id: string | null;
                            origin: string | null;
                            send_id: string | null;
                        };
                    };
                };
            };
            responses: {
                /** @description Acknowledged. Anything else is retried for 24 hours. */
                "2XX": {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "message.failed": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * A message we sent failed.
         * @description Sent to every webhook endpoint subscribed to this type. Signed per Standard Webhooks.
         */
        post: {
            parameters: {
                query?: never;
                header: {
                    /** @description The event id (evt_…), stable across retries. */
                    "webhook-id": string;
                    /** @description Unix time in seconds; reject a timestamp more than 5 minutes away. */
                    "webhook-timestamp": string;
                    /** @description v1,<base64 HMAC-SHA256 of id.timestamp.body>, keyed with the base64-decoded part of the secret after whsec_; during a rotation, two signatures separated by a space. */
                    "webhook-signature": string;
                };
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        /** @description evt_ followed by 32 hex characters; stable across retries and replays. Also sent in webhook-id. */
                        id: string;
                        /** @constant */
                        type: "message.failed";
                        /** @description ISO 8601 date-time */
                        created_at: string;
                        /** @description The workspace (tenant) ID. */
                        workspace_id: string;
                        data: {
                            contact: {
                                id: string;
                                phone: string | null;
                                name: string | null;
                                external_id: string | null;
                                opted_out: {
                                    whatsapp: boolean;
                                    rcs: boolean;
                                };
                                conversation_url: string | null;
                            };
                            /** @enum {string} */
                            channel: "whatsapp" | "rcs";
                            message_id: string | null;
                            origin: string | null;
                            send_id: string | null;
                            reason: string | null;
                            meta_code: number | null;
                        };
                    };
                };
            };
            responses: {
                /** @description Acknowledged. Anything else is retried for 24 hours. */
                "2XX": {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "link.clicked": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * A contact clicked a tracked link.
         * @description Sent to every webhook endpoint subscribed to this type. Signed per Standard Webhooks.
         */
        post: {
            parameters: {
                query?: never;
                header: {
                    /** @description The event id (evt_…), stable across retries. */
                    "webhook-id": string;
                    /** @description Unix time in seconds; reject a timestamp more than 5 minutes away. */
                    "webhook-timestamp": string;
                    /** @description v1,<base64 HMAC-SHA256 of id.timestamp.body>, keyed with the base64-decoded part of the secret after whsec_; during a rotation, two signatures separated by a space. */
                    "webhook-signature": string;
                };
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        /** @description evt_ followed by 32 hex characters; stable across retries and replays. Also sent in webhook-id. */
                        id: string;
                        /** @constant */
                        type: "link.clicked";
                        /** @description ISO 8601 date-time */
                        created_at: string;
                        /** @description The workspace (tenant) ID. */
                        workspace_id: string;
                        data: {
                            contact: {
                                id: string;
                                phone: string | null;
                                name: string | null;
                                external_id: string | null;
                                opted_out: {
                                    whatsapp: boolean;
                                    rcs: boolean;
                                };
                                conversation_url: string | null;
                            };
                            link: string;
                            template: string | null;
                            destination: string | null;
                        };
                    };
                };
            };
            responses: {
                /** @description Acknowledged. Anything else is retried for 24 hours. */
                "2XX": {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "contact.opted_out": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * A contact opted out (STOP).
         * @description Sent to every webhook endpoint subscribed to this type. Signed per Standard Webhooks.
         */
        post: {
            parameters: {
                query?: never;
                header: {
                    /** @description The event id (evt_…), stable across retries. */
                    "webhook-id": string;
                    /** @description Unix time in seconds; reject a timestamp more than 5 minutes away. */
                    "webhook-timestamp": string;
                    /** @description v1,<base64 HMAC-SHA256 of id.timestamp.body>, keyed with the base64-decoded part of the secret after whsec_; during a rotation, two signatures separated by a space. */
                    "webhook-signature": string;
                };
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        /** @description evt_ followed by 32 hex characters; stable across retries and replays. Also sent in webhook-id. */
                        id: string;
                        /** @constant */
                        type: "contact.opted_out";
                        /** @description ISO 8601 date-time */
                        created_at: string;
                        /** @description The workspace (tenant) ID. */
                        workspace_id: string;
                        data: {
                            contact: {
                                id: string;
                                phone: string | null;
                                name: string | null;
                                external_id: string | null;
                                opted_out: {
                                    whatsapp: boolean;
                                    rcs: boolean;
                                };
                                conversation_url: string | null;
                            };
                            channel: ("whatsapp" | "rcs") | null;
                            source: string | null;
                        };
                    };
                };
            };
            responses: {
                /** @description Acknowledged. Anything else is retried for 24 hours. */
                "2XX": {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "conversation.analyzed": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * A conversation was analyzed (intent, sentiment, satisfaction, urgency).
         * @description Sent to every webhook endpoint subscribed to this type. Signed per Standard Webhooks.
         */
        post: {
            parameters: {
                query?: never;
                header: {
                    /** @description The event id (evt_…), stable across retries. */
                    "webhook-id": string;
                    /** @description Unix time in seconds; reject a timestamp more than 5 minutes away. */
                    "webhook-timestamp": string;
                    /** @description v1,<base64 HMAC-SHA256 of id.timestamp.body>, keyed with the base64-decoded part of the secret after whsec_; during a rotation, two signatures separated by a space. */
                    "webhook-signature": string;
                };
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        /** @description evt_ followed by 32 hex characters; stable across retries and replays. Also sent in webhook-id. */
                        id: string;
                        /** @constant */
                        type: "conversation.analyzed";
                        /** @description ISO 8601 date-time */
                        created_at: string;
                        /** @description The workspace (tenant) ID. */
                        workspace_id: string;
                        data: {
                            contact: {
                                id: string;
                                phone: string | null;
                                name: string | null;
                                external_id: string | null;
                                opted_out: {
                                    whatsapp: boolean;
                                    rcs: boolean;
                                };
                                conversation_url: string | null;
                            };
                            conversation_id: string | null;
                            intent: string;
                            sentiment: string;
                            satisfaction: number | null;
                            urgency: number | null;
                            resolved: boolean;
                            topic: string;
                            action_suggestion: string;
                            handled_by: string;
                            exchanges_count: number;
                            summary: string | null;
                        };
                    };
                };
            };
            responses: {
                /** @description Acknowledged. Anything else is retried for 24 hours. */
                "2XX": {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "contact.risk_changed": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * A contact’s disengagement risk level changed.
         * @description Sent to every webhook endpoint subscribed to this type. Signed per Standard Webhooks.
         */
        post: {
            parameters: {
                query?: never;
                header: {
                    /** @description The event id (evt_…), stable across retries. */
                    "webhook-id": string;
                    /** @description Unix time in seconds; reject a timestamp more than 5 minutes away. */
                    "webhook-timestamp": string;
                    /** @description v1,<base64 HMAC-SHA256 of id.timestamp.body>, keyed with the base64-decoded part of the secret after whsec_; during a rotation, two signatures separated by a space. */
                    "webhook-signature": string;
                };
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        /** @description evt_ followed by 32 hex characters; stable across retries and replays. Also sent in webhook-id. */
                        id: string;
                        /** @constant */
                        type: "contact.risk_changed";
                        /** @description ISO 8601 date-time */
                        created_at: string;
                        /** @description The workspace (tenant) ID. */
                        workspace_id: string;
                        data: {
                            contact: {
                                id: string;
                                phone: string | null;
                                name: string | null;
                                external_id: string | null;
                                opted_out: {
                                    whatsapp: boolean;
                                    rcs: boolean;
                                };
                                conversation_url: string | null;
                            };
                            /** @enum {string} */
                            level: "inconnu" | "faible" | "moyen" | "eleve";
                            previous_level: ("inconnu" | "faible" | "moyen" | "eleve") | null;
                            score: number | null;
                            reasons: ("stop" | "bloque" | "silence_60j" | "silence_30j" | "sans_reponse" | "non_lu" | "reclamation" | "negatif" | "insatisfait" | "injoignable")[];
                        };
                    };
                };
            };
            responses: {
                /** @description Acknowledged. Anything else is retried for 24 hours. */
                "2XX": {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "template.status_changed": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Meta approved, rejected, paused or disabled one of your templates.
         * @description Sent to every webhook endpoint subscribed to this type. Signed per Standard Webhooks.
         */
        post: {
            parameters: {
                query?: never;
                header: {
                    /** @description The event id (evt_…), stable across retries. */
                    "webhook-id": string;
                    /** @description Unix time in seconds; reject a timestamp more than 5 minutes away. */
                    "webhook-timestamp": string;
                    /** @description v1,<base64 HMAC-SHA256 of id.timestamp.body>, keyed with the base64-decoded part of the secret after whsec_; during a rotation, two signatures separated by a space. */
                    "webhook-signature": string;
                };
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        /** @description evt_ followed by 32 hex characters; stable across retries and replays. Also sent in webhook-id. */
                        id: string;
                        /** @constant */
                        type: "template.status_changed";
                        /** @description ISO 8601 date-time */
                        created_at: string;
                        /** @description The workspace (tenant) ID. */
                        workspace_id: string;
                        data: {
                            template: {
                                id: string;
                                name: string;
                                language: string;
                            };
                            /** @description Meta’s event, lowercase: approved, rejected, paused, disabled… */
                            status: string;
                            reason: string | null;
                        };
                    };
                };
            };
            responses: {
                /** @description Acknowledged. Anything else is retried for 24 hours. */
                "2XX": {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "agent.action": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * An AI agent triggered one of your actions during a conversation (once a day per contact and action).
         * @description Sent to every webhook endpoint subscribed to this type. Signed per Standard Webhooks.
         */
        post: {
            parameters: {
                query?: never;
                header: {
                    /** @description The event id (evt_…), stable across retries. */
                    "webhook-id": string;
                    /** @description Unix time in seconds; reject a timestamp more than 5 minutes away. */
                    "webhook-timestamp": string;
                    /** @description v1,<base64 HMAC-SHA256 of id.timestamp.body>, keyed with the base64-decoded part of the secret after whsec_; during a rotation, two signatures separated by a space. */
                    "webhook-signature": string;
                };
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        /** @description evt_ followed by 32 hex characters; stable across retries and replays. Also sent in webhook-id. */
                        id: string;
                        /** @constant */
                        type: "agent.action";
                        /** @description ISO 8601 date-time */
                        created_at: string;
                        /** @description The workspace (tenant) ID. */
                        workspace_id: string;
                        data: {
                            contact: {
                                id: string;
                                phone: string | null;
                                name: string | null;
                                external_id: string | null;
                                opted_out: {
                                    whatsapp: boolean;
                                    rcs: boolean;
                                };
                                conversation_url: string | null;
                            } | null;
                            conversation_id: string;
                            agent: {
                                id: string;
                            };
                            action: {
                                /** @description The action’s ID: stable when the action is renamed. */
                                id: string;
                                name: string;
                            };
                            /** @description The fields the agent collected, by code; a field the contact did not give is absent. Dates are YYYY-MM-DD. */
                            fields: {
                                [key: string]: string | number;
                            };
                            /** @constant */
                            channel: "whatsapp";
                        };
                    };
                };
            };
            responses: {
                /** @description Acknowledged. Anything else is retried for 24 hours. */
                "2XX": {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "conversation.needs_reply": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Your application should reply.
         * @description Sent only to the endpoint designated as the responder (the workspace answers through your application), whether or not it subscribed to this type. Signed per Standard Webhooks.
         */
        post: {
            parameters: {
                query?: never;
                header: {
                    /** @description The event id (evt_…), stable across retries. */
                    "webhook-id": string;
                    /** @description Unix time in seconds; reject a timestamp more than 5 minutes away. */
                    "webhook-timestamp": string;
                    /** @description v1,<base64 HMAC-SHA256 of id.timestamp.body>, keyed with the base64-decoded part of the secret after whsec_; during a rotation, two signatures separated by a space. */
                    "webhook-signature": string;
                };
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        /** @description evt_ followed by 32 hex characters; stable across retries and replays. Also sent in webhook-id. */
                        id: string;
                        /** @constant */
                        type: "conversation.needs_reply";
                        /** @description ISO 8601 date-time */
                        created_at: string;
                        /** @description The workspace (tenant) ID. */
                        workspace_id: string;
                        data: {
                            contact: {
                                id: string;
                                phone: string | null;
                                name: string | null;
                                external_id: string | null;
                                opted_out: {
                                    whatsapp: boolean;
                                    rcs: boolean;
                                };
                                conversation_url: string | null;
                            } | null;
                            conversation_id: string | null;
                            /** @constant */
                            channel: "whatsapp";
                            message_id: string | null;
                            message_type: string | null;
                            text: string | null;
                            transcription: string | null;
                            /** @description The answers of a WhatsApp Flow the contact just submitted (the payload of its final action), or null for any other message. Read from the stored reply, capped at 2,000 characters: a longer reply comes back null. Typed by the contact: validate it before use. */
                            form_response: {
                                [key: string]: unknown;
                            } | null;
                            reply_with: {
                                /** @constant */
                                method: "POST";
                                /** @constant */
                                path: "/v1/messages/whatsapp";
                            };
                        };
                    };
                };
            };
            responses: {
                /** @description Acknowledged. Anything else is retried for 24 hours. */
                "2XX": {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    test: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * A test event.
         * @description Sent only by POST /v1/webhooks/{webhookId}/test, to that endpoint. Signed per Standard Webhooks.
         */
        post: {
            parameters: {
                query?: never;
                header: {
                    /** @description The event id (evt_…), stable across retries. */
                    "webhook-id": string;
                    /** @description Unix time in seconds; reject a timestamp more than 5 minutes away. */
                    "webhook-timestamp": string;
                    /** @description v1,<base64 HMAC-SHA256 of id.timestamp.body>, keyed with the base64-decoded part of the secret after whsec_; during a rotation, two signatures separated by a space. */
                    "webhook-signature": string;
                };
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        /** @description evt_ followed by 32 hex characters; stable across retries and replays. Also sent in webhook-id. */
                        id: string;
                        /** @constant */
                        type: "test";
                        /** @description ISO 8601 date-time */
                        created_at: string;
                        /** @description The workspace (tenant) ID. */
                        workspace_id: string;
                        data: {
                            message: string;
                        };
                    };
                };
            };
            responses: {
                /** @description Acknowledged. Anything else is retried for 24 hours. */
                "2XX": {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export interface components {
    schemas: {
        Error: {
            /** @description A human-readable message (French). */
            error: string;
            /**
             * @description The stable machine-readable code, on every JSON error response of the API. A 5xx may arrive without this body (a generic error page replaced it on the way).
             * @enum {string}
             */
            code?: "invalid_body" | "invalid_recipient" | "invalid_phone" | "unauthorized" | "missing_scope" | "tenant_locked" | "unknown_contact" | "duplicate" | "identity_conflict" | "blocked_contact" | "opted_out" | "no_consent" | "window_closed" | "missing_variable" | "no_phone" | "rcs_unreachable" | "rcs_not_enabled" | "no_whatsapp_number" | "meta_rejected" | "invalid_header_media" | "template_rejected" | "meta_auth_failed" | "webhook_not_found" | "delivery_not_found" | "delivery_not_replayable" | "webhooks_unavailable" | "field_exists" | "number_unlinked" | "number_suspended" | "number_frozen" | "whatsapp_credit_exhausted" | "whatsapp_credit_line_inactive" | "whatsapp_budget_reached" | "budget_raise_forbidden" | "agency_required" | "client_not_found" | "agency_suspended" | "client_limit_reached" | "scenario_not_found" | "node_not_found" | "template_not_found" | "rcs_message_not_found" | "send_not_found" | "conversation_not_found" | "message_not_found" | "invalid_cursor" | "no_media" | "media_expired" | "media_unavailable" | "scenario_ambiguous" | "unsendable_target" | "template_category_unknown" | "template_not_approved" | "template_button_unknown" | "quick_reply_unwired" | "agent_unavailable" | "field_unknown" | "file_refused" | "scenario_name_taken" | "scenario_managed_in_console" | "scenario_changed" | "scenario_not_describable" | "scenario_in_use" | "precondition_required" | "idempotency_key_required" | "idempotency_in_progress" | "idempotency_key_reused" | "rate_limited" | "quota_exceeded" | "plan_feature_unavailable" | "plan_limit_reached" | "route_not_found" | "internal_error";
            /** @description On meta_rejected: Meta’s own error number (131047, 132000…), null when Meta gives none. */
            metaCode?: number | null;
            /** @description On 402 (plan_feature_unavailable, plan_limit_reached): the page where the plan is upgraded. */
            upgradeUrl?: string;
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    listConversations: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
                needsReply?: boolean;
            };
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            id: string;
                            contact: {
                                id: string | null;
                                phone: string | null;
                                name: string | null;
                                externalId: string | null;
                                /** @description WhatsApp id of a contact who hides their number (phone is then null). */
                                bsuid: string | null;
                            };
                            /** @description ISO 8601 date-time */
                            lastMessageAt: string;
                            lastDirection: ("in" | "out") | null;
                            windowExpiresAt: string | null;
                            /** @enum {string} */
                            handledBy: "team" | "meta_agent" | "automation";
                            needsReply: boolean;
                            archived: boolean;
                        }[];
                        nextCursor: string | null;
                    };
                };
            };
            /** @description Error: invalid_body, invalid_cursor. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    getConversation: {
        parameters: {
            query?: never;
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path: {
                conversationId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        contact: {
                            id: string | null;
                            phone: string | null;
                            name: string | null;
                            externalId: string | null;
                            /** @description WhatsApp id of a contact who hides their number (phone is then null). */
                            bsuid: string | null;
                        };
                        /** @description ISO 8601 date-time */
                        lastMessageAt: string;
                        lastDirection: ("in" | "out") | null;
                        windowExpiresAt: string | null;
                        /** @enum {string} */
                        handledBy: "team" | "meta_agent" | "automation";
                        needsReply: boolean;
                        archived: boolean;
                    };
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: conversation_not_found, client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    listConversationMessages: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
            };
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path: {
                conversationId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            id: string;
                            conversationId: string;
                            /** @enum {string} */
                            direction: "in" | "out";
                            /** @enum {string} */
                            channel: "whatsapp" | "rcs";
                            type: string | null;
                            text: string | null;
                            buttonPayload: string | null;
                            transcription: string | null;
                            media: {
                                mimeType: string | null;
                                filename: string | null;
                                expired: boolean;
                            } | null;
                            status: ("sent" | "delivered" | "read" | "failed") | null;
                            statusAt: string | null;
                            error: {
                                code: number | null;
                                reason: string | null;
                            } | null;
                            /** @description A message from before the number was connected, brought over from the WhatsApp Business app. It is only read in its conversation: no status, no file. */
                            imported: boolean;
                            /** @description ISO 8601 date-time */
                            createdAt: string;
                        }[];
                        nextCursor: string | null;
                    };
                };
            };
            /** @description Error: invalid_body, invalid_cursor. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: conversation_not_found, client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    getMessage: {
        parameters: {
            query?: never;
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path: {
                messageId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        conversationId: string;
                        /** @enum {string} */
                        direction: "in" | "out";
                        /** @enum {string} */
                        channel: "whatsapp" | "rcs";
                        type: string | null;
                        text: string | null;
                        buttonPayload: string | null;
                        transcription: string | null;
                        media: {
                            mimeType: string | null;
                            filename: string | null;
                            expired: boolean;
                        } | null;
                        status: ("sent" | "delivered" | "read" | "failed") | null;
                        statusAt: string | null;
                        error: {
                            code: number | null;
                            reason: string | null;
                        } | null;
                        /** @description A message from before the number was connected, brought over from the WhatsApp Business app. It is only read in its conversation: no status, no file. */
                        imported: boolean;
                        /** @description ISO 8601 date-time */
                        createdAt: string;
                    };
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: message_not_found, client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    getMessageMedia: {
        parameters: {
            query?: never;
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path: {
                messageId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The file, served with its own content type (image, audio, video, document). */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": unknown;
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: message_not_found, no_media, client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: media_expired. */
            410: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: media_unavailable. */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    upsertContact: {
        parameters: {
            query?: never;
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    contactId?: string;
                    externalId?: string;
                    phone?: string;
                    bsuid?: string;
                    name?: string;
                    fields?: {
                        [key: string]: string | number | boolean;
                    };
                    tags?: (string | number)[];
                    /** @enum {string} */
                    consent?: "opted_in" | "opted_out";
                    consentSource?: string;
                    optIn?: unknown;
                    optInSource?: unknown;
                };
            };
        };
        responses: {
            /** @description Success. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        contactId: string;
                        /** @enum {string} */
                        status: "created" | "updated";
                    };
                };
            };
            /** @description Error: invalid_body, invalid_recipient, invalid_phone. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: plan_limit_reached. */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: unknown_contact, client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: identity_conflict, opted_out. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    upsertContacts: {
        parameters: {
            query?: never;
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    contacts: {
                        /** Format: uuid */
                        contactId?: string;
                        externalId?: string;
                        phone?: string;
                        bsuid?: string;
                        name?: string;
                        fields?: {
                            [key: string]: string | number | boolean;
                        };
                        tags?: (string | number)[];
                        /** @enum {string} */
                        consent?: "opted_in" | "opted_out";
                        consentSource?: string;
                        optIn?: unknown;
                        optInSource?: unknown;
                    }[];
                };
            };
        };
        responses: {
            /** @description Success. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        results: ({
                            index: number;
                            /** @enum {string} */
                            status: "created" | "updated";
                            contactId: string;
                        } | {
                            index: number;
                            /** @constant */
                            status: "error";
                            /** @enum {string} */
                            code: "invalid_body" | "invalid_recipient" | "invalid_phone" | "unauthorized" | "missing_scope" | "tenant_locked" | "unknown_contact" | "duplicate" | "identity_conflict" | "blocked_contact" | "opted_out" | "no_consent" | "window_closed" | "missing_variable" | "no_phone" | "rcs_unreachable" | "rcs_not_enabled" | "no_whatsapp_number" | "meta_rejected" | "invalid_header_media" | "template_rejected" | "meta_auth_failed" | "webhook_not_found" | "delivery_not_found" | "delivery_not_replayable" | "webhooks_unavailable" | "field_exists" | "number_unlinked" | "number_suspended" | "number_frozen" | "whatsapp_credit_exhausted" | "whatsapp_credit_line_inactive" | "whatsapp_budget_reached" | "budget_raise_forbidden" | "agency_required" | "client_not_found" | "agency_suspended" | "client_limit_reached" | "scenario_not_found" | "node_not_found" | "template_not_found" | "rcs_message_not_found" | "send_not_found" | "conversation_not_found" | "message_not_found" | "invalid_cursor" | "no_media" | "media_expired" | "media_unavailable" | "scenario_ambiguous" | "unsendable_target" | "template_category_unknown" | "template_not_approved" | "template_button_unknown" | "quick_reply_unwired" | "agent_unavailable" | "field_unknown" | "file_refused" | "scenario_name_taken" | "scenario_managed_in_console" | "scenario_changed" | "scenario_not_describable" | "scenario_in_use" | "precondition_required" | "idempotency_key_required" | "idempotency_in_progress" | "idempotency_key_reused" | "rate_limited" | "quota_exceeded" | "plan_feature_unavailable" | "plan_limit_reached" | "route_not_found" | "internal_error";
                            reason: string;
                        })[];
                        created: number;
                        updated: number;
                        errors: number;
                    };
                };
            };
            /** @description Error: invalid_body. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    getContact: {
        parameters: {
            query?: never;
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path: {
                contactId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        contactId: string;
                        externalId: string | null;
                        phone: string | null;
                        bsuid: string | null;
                        name: string | null;
                        fields: {
                            [key: string]: unknown;
                        };
                        tags: string[];
                        consent: {
                            /** @enum {string} */
                            status: "opted_in" | "opted_out" | "unknown";
                            source: string | null;
                            optedOutAt: string | null;
                        };
                        rcsOptedOutAt: string | null;
                        blocked: boolean;
                        reachability: {
                            whatsapp: boolean | null;
                            rcs: boolean | null;
                        };
                        engagementRisk: {
                            /** @enum {string} */
                            level: "inconnu" | "faible" | "moyen" | "eleve";
                            score: number | null;
                            reasons: ("stop" | "bloque" | "silence_60j" | "silence_30j" | "sans_reponse" | "non_lu" | "reclamation" | "negatif" | "insatisfait" | "injoignable")[];
                            /** @description ISO 8601 date-time */
                            computedAt: string;
                        } | null;
                        lastAnalysis: {
                            /** @enum {string} */
                            intent: "demande_devis" | "sav" | "reclamation" | "information" | "prise_rdv" | "achat" | "suivi_commande" | "retour" | "autre";
                            /** @enum {string} */
                            sentiment: "positif" | "neutre" | "negatif";
                            satisfaction: number | null;
                            urgency: number | null;
                            resolved: boolean;
                            topic: string;
                            /** @enum {string} */
                            handledBy: "humain" | "automatise" | "mba";
                            /** @enum {string} */
                            actionSuggestion: "creer_devis" | "rappeler" | "relancer" | "escalader" | "aucune";
                            /** @description ISO 8601 date-time */
                            analyzedAt: string;
                        } | null;
                        conversationUrl: string | null;
                        /** @description ISO 8601 date-time */
                        createdAt: string;
                    };
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: unknown_contact, client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    deleteContact: {
        parameters: {
            query?: never;
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path: {
                contactId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        deleted: true;
                        conversations: number;
                        messages: number;
                    };
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: plan_limit_reached. */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: unknown_contact, client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    updateContact: {
        parameters: {
            query?: never;
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path: {
                contactId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    name?: string | null;
                    fields?: {
                        [key: string]: string | number | boolean | null;
                    };
                    addTags?: (string | number)[];
                    removeTags?: (string | number)[];
                    /** @enum {string} */
                    consent?: "opted_in" | "opted_out";
                    consentSource?: string;
                    externalId?: string;
                    phone?: unknown;
                    bsuid?: unknown;
                };
            };
        };
        responses: {
            /** @description Success. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        contactId: string;
                    };
                };
            };
            /** @description Error: invalid_body, invalid_phone. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: unknown_contact, client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: identity_conflict, opted_out. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    searchContact: {
        parameters: {
            query?: never;
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    externalId?: string;
                    phone?: string;
                    bsuid?: string;
                };
            };
        };
        responses: {
            /** @description Success. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        contact: {
                            contactId: string;
                            externalId: string | null;
                            phone: string | null;
                            bsuid: string | null;
                            name: string | null;
                            fields: {
                                [key: string]: unknown;
                            };
                            tags: string[];
                            consent: {
                                /** @enum {string} */
                                status: "opted_in" | "opted_out" | "unknown";
                                source: string | null;
                                optedOutAt: string | null;
                            };
                            rcsOptedOutAt: string | null;
                            blocked: boolean;
                            reachability: {
                                whatsapp: boolean | null;
                                rcs: boolean | null;
                            };
                            engagementRisk: {
                                /** @enum {string} */
                                level: "inconnu" | "faible" | "moyen" | "eleve";
                                score: number | null;
                                reasons: ("stop" | "bloque" | "silence_60j" | "silence_30j" | "sans_reponse" | "non_lu" | "reclamation" | "negatif" | "insatisfait" | "injoignable")[];
                                /** @description ISO 8601 date-time */
                                computedAt: string;
                            } | null;
                            lastAnalysis: {
                                /** @enum {string} */
                                intent: "demande_devis" | "sav" | "reclamation" | "information" | "prise_rdv" | "achat" | "suivi_commande" | "retour" | "autre";
                                /** @enum {string} */
                                sentiment: "positif" | "neutre" | "negatif";
                                satisfaction: number | null;
                                urgency: number | null;
                                resolved: boolean;
                                topic: string;
                                /** @enum {string} */
                                handledBy: "humain" | "automatise" | "mba";
                                /** @enum {string} */
                                actionSuggestion: "creer_devis" | "rappeler" | "relancer" | "escalader" | "aucune";
                                /** @description ISO 8601 date-time */
                                analyzedAt: string;
                            } | null;
                            conversationUrl: string | null;
                            /** @description ISO 8601 date-time */
                            createdAt: string;
                        } | null;
                    };
                };
            };
            /** @description Error: invalid_body, invalid_phone. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    listFields: {
        parameters: {
            query?: never;
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            key: string;
                            label: string;
                            type: string;
                        }[];
                    };
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    createField: {
        parameters: {
            query?: never;
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    label: string;
                    /** @enum {string} */
                    type: "text" | "number" | "date" | "datetime" | "boolean" | "url" | "json";
                };
            };
        };
        responses: {
            /** @description Success. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        key: string;
                        label: string;
                        type: string;
                    };
                };
            };
            /** @description Error: invalid_body. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: field_exists. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    sendMessage: {
        parameters: {
            query?: never;
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @constant */
                    messaging_product?: "whatsapp";
                    /** @constant */
                    recipient_type?: "individual";
                    to?: string;
                    /** Format: uuid */
                    contactId?: string;
                    externalId?: string;
                    /** @enum {string} */
                    type: "text" | "image" | "video" | "audio" | "document" | "location" | "reaction" | "interactive";
                    text?: {
                        body: string;
                        preview_url?: boolean;
                    };
                    image?: {
                        /** Format: uri */
                        link: string;
                        caption?: string;
                    };
                    video?: {
                        /** Format: uri */
                        link: string;
                        caption?: string;
                    };
                    audio?: {
                        /** Format: uri */
                        link: string;
                        voice?: boolean;
                    };
                    document?: {
                        /** Format: uri */
                        link: string;
                        caption?: string;
                        filename?: string;
                    };
                    location?: {
                        latitude: number;
                        longitude: number;
                        name?: string;
                        address?: string;
                    };
                    reaction?: {
                        message_id: string;
                        emoji: string;
                    };
                    interactive?: {
                        /** @constant */
                        type: "button";
                        header?: {
                            /** @constant */
                            type: "text";
                            text: string;
                        } | {
                            /** @constant */
                            type: "image";
                            image: {
                                /** Format: uri */
                                link: string;
                            };
                        } | {
                            /** @constant */
                            type: "video";
                            video: {
                                /** Format: uri */
                                link: string;
                            };
                        } | {
                            /** @constant */
                            type: "document";
                            document: {
                                /** Format: uri */
                                link: string;
                                filename?: string;
                            };
                        };
                        body: {
                            text: string;
                        };
                        footer?: {
                            text: string;
                        };
                        action: {
                            buttons: {
                                /** @constant */
                                type: "reply";
                                reply: {
                                    id: string;
                                    title: string;
                                };
                            }[];
                        };
                    } | {
                        /** @constant */
                        type: "list";
                        header?: {
                            /** @constant */
                            type: "text";
                            text: string;
                        };
                        body: {
                            text: string;
                        };
                        footer?: {
                            text: string;
                        };
                        action: {
                            button: string;
                            sections: {
                                title?: string;
                                rows: {
                                    id: string;
                                    title: string;
                                    description?: string;
                                }[];
                            }[];
                        };
                    } | {
                        /** @constant */
                        type: "cta_url";
                        header?: {
                            /** @constant */
                            type: "text";
                            text: string;
                        } | {
                            /** @constant */
                            type: "image";
                            image: {
                                /** Format: uri */
                                link: string;
                            };
                        } | {
                            /** @constant */
                            type: "video";
                            video: {
                                /** Format: uri */
                                link: string;
                            };
                        } | {
                            /** @constant */
                            type: "document";
                            document: {
                                /** Format: uri */
                                link: string;
                                filename?: string;
                            };
                        };
                        body: {
                            text: string;
                        };
                        footer?: {
                            text: string;
                        };
                        action: {
                            /** @constant */
                            name: "cta_url";
                            parameters: {
                                display_text: string;
                                /** Format: uri */
                                url: string;
                            };
                        };
                    } | {
                        /** @constant */
                        type: "flow";
                        header?: {
                            /** @constant */
                            type: "text";
                            text: string;
                        };
                        body: {
                            text: string;
                        };
                        footer?: {
                            text: string;
                        };
                        action: {
                            /** @constant */
                            name: "flow";
                            parameters: {
                                /** @constant */
                                flow_message_version: "3";
                                flow_id?: string;
                                flow_name?: string;
                                flow_token: string;
                                flow_cta: string;
                                /** @constant */
                                flow_action?: "navigate";
                                flow_action_payload?: {
                                    screen: string;
                                    data?: {
                                        [key: string]: unknown;
                                    };
                                };
                            };
                        };
                    };
                };
            };
        };
        responses: {
            /** @description Success. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        messageId: string;
                        conversationId: string | null;
                        /** @enum {string} */
                        channel: "whatsapp" | "rcs";
                        /** @enum {string} */
                        journal: "recorded" | "unrecorded";
                    };
                };
            };
            /** @description Error: invalid_body, invalid_recipient, invalid_phone. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: whatsapp_credit_exhausted, whatsapp_budget_reached. */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: unknown_contact, client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: identity_conflict, blocked_contact, opted_out, no_whatsapp_number, number_unlinked, number_suspended, number_frozen, whatsapp_credit_line_inactive, meta_auth_failed. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: window_closed, meta_rejected. */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    sendWhatsappText: {
        parameters: {
            query?: never;
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    contactId?: string;
                    externalId?: string;
                    phone?: string;
                    bsuid?: string;
                    text: string;
                    /** @enum {string} */
                    consent?: "opted_in";
                    consentSource?: string;
                };
            };
        };
        responses: {
            /** @description Success. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        messageId: string;
                        conversationId: string | null;
                        /** @enum {string} */
                        channel: "whatsapp" | "rcs";
                        /** @enum {string} */
                        journal: "recorded" | "unrecorded";
                    };
                };
            };
            /** @description Queued, nothing sent yet: on a number linked by QR code, a text outside the 24-hour window to someone who wrote to the number. It leaves spaced out and counts in the month's messages. Such a number never writes first: to someone who never wrote, the answer is 422 window_closed. */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        status: "queued";
                        /** @description The queued message id, not a WhatsApp message id. */
                        id: string;
                        /** @description When the message is due to leave (ISO 8601 date-time). */
                        scheduledAt: string;
                        /** @description The conversation of the person who wrote. */
                        conversationId: string | null;
                        /** @constant */
                        channel: "whatsapp";
                    };
                };
            };
            /** @description Error: invalid_body, invalid_recipient, invalid_phone. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: whatsapp_credit_exhausted, whatsapp_budget_reached, plan_limit_reached. */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: unknown_contact, client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: identity_conflict, blocked_contact, opted_out, no_whatsapp_number, number_unlinked, number_suspended, number_frozen, whatsapp_credit_line_inactive, meta_auth_failed. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: window_closed, meta_rejected, no_phone. */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    sendRcsText: {
        parameters: {
            query?: never;
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    contactId?: string;
                    externalId?: string;
                    phone?: string;
                    bsuid?: string;
                    text: string;
                };
            };
        };
        responses: {
            /** @description Success. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        messageId: string;
                        conversationId: string | null;
                        /** @enum {string} */
                        channel: "whatsapp" | "rcs";
                        /** @enum {string} */
                        journal: "recorded" | "unrecorded";
                    };
                };
            };
            /** @description Error: invalid_body, invalid_recipient, invalid_phone. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: unknown_contact, client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: identity_conflict, blocked_contact, opted_out, no_consent, rcs_not_enabled. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: no_phone, rcs_unreachable. */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    createSend: {
        parameters: {
            query?: never;
            header?: {
                /** @description Makes the call safe to replay: the same key returns the first result. Required unless the body has idempotencyKey. */
                "Idempotency-Key"?: string;
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    idempotencyKey?: string;
                    target: {
                        template: {
                            name: string;
                            language: string;
                        };
                    } | {
                        scenario: string;
                    } | {
                        node: string;
                    } | {
                        rcsMessage: string;
                    };
                    recipients: {
                        /** Format: uuid */
                        contactId?: string;
                        externalId?: string;
                        phone?: string;
                        bsuid?: string;
                        /** @enum {string} */
                        consent?: "opted_in" | "opted_out";
                        consentSource?: string;
                        /** @description Values for this recipient only, never written on the record: the {{name}} of an RCS message, or a template parameter of source variable. */
                        variables?: {
                            [key: string]: string;
                        };
                        /** @description Template target with a DOCUMENT header only, and a single recipient per call: the PDF of this recipient, sent in place of the template’s file. */
                        document?: {
                            /** @description The https address of the PDF, final (no redirect is followed), 5 MB at most. It is downloaded during the call and never stored: a short-lived signed address is fine. A retry under the same idempotency key must send the same body, this address included: an address signed again is refused (422 idempotency_key_reused), so keep the first one for the retries of a call. */
                            url: string;
                            /** @description The name the recipient sees. Omitted: the last segment of the address. */
                            filename?: string;
                        };
                    }[];
                    /** @description Template parameters: positions run from 1 to N, with no gap and no repeat. On a scenario target, omitted or empty = the fields chosen in its opening block, when they cover every variable of its template. */
                    params?: {
                        position: number;
                        source: {
                            /** @constant */
                            type: "field";
                            key: string;
                        } | {
                            /** @constant */
                            type: "attribute";
                            /** @enum {string} */
                            key: "name" | "phone" | "bsuid" | "wa_id";
                        } | {
                            /** @constant */
                            type: "now";
                        } | {
                            /** @constant */
                            type: "literal";
                            value: string;
                        } | {
                            /** @constant */
                            type: "variable";
                            key: string;
                        };
                        fallback?: string;
                    }[];
                    /** @enum {string} */
                    category?: "marketing" | "utility";
                    ratePerMinute?: number;
                    phoneNumberId?: string;
                };
            };
        };
        responses: {
            /** @description Success. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        sendId: string;
                        /** @enum {string} */
                        opening: "whatsapp_template" | "whatsapp_session" | "rcs";
                        recipientCount: number;
                        created: number;
                        matched: number;
                        skipped: {
                            index: number;
                            /** @enum {string} */
                            reason: "invalid_recipient" | "invalid_phone" | "unknown_contact" | "duplicate" | "identity_conflict" | "blocked_contact" | "opted_out" | "no_consent" | "window_closed" | "missing_variable" | "no_phone" | "plan_limit_reached";
                        }[];
                        skippedTotal: number;
                    };
                };
            };
            /** @description Error: invalid_body, idempotency_key_required. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: whatsapp_credit_exhausted, whatsapp_budget_reached, plan_feature_unavailable, plan_limit_reached. */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: template_not_found, scenario_not_found, node_not_found, rcs_message_not_found, client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: idempotency_in_progress, no_whatsapp_number, number_unlinked, number_suspended, number_frozen, whatsapp_credit_line_inactive, scenario_ambiguous, rcs_not_enabled. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: idempotency_key_reused, template_category_unknown, unsendable_target, invalid_header_media. */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    getSend: {
        parameters: {
            query?: never;
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path: {
                sendId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        sendId: string;
                        /** @enum {string} */
                        status: "draft" | "running" | "paused" | "completed" | "failed" | "scheduled";
                        target: {
                            template: {
                                name: string;
                                language: string;
                            };
                        } | {
                            scenario: string | null;
                        } | {
                            node: string | null;
                        } | {
                            rcsMessage: string | null;
                        };
                        opening: ("whatsapp_template" | "whatsapp_session" | "rcs") | null;
                        /** @description ISO 8601 date-time */
                        createdAt: string;
                        counts: {
                            pending: number;
                            sending: number;
                            sent: number;
                            failed: number;
                            skipped: number;
                        };
                        recipientsTotal: number;
                        recipients: {
                            contactId: string;
                            externalId: string | null;
                            /** @enum {string} */
                            channel: "whatsapp" | "rcs" | "email";
                            status: string;
                            messageId: string | null;
                            delivery: string | null;
                            error: {
                                message: string;
                                metaCode: number | null;
                            } | null;
                            sentAt: string | null;
                        }[];
                    };
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: send_not_found, client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    getMessageBudget: {
        parameters: {
            query?: never;
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        amount_eur: number | null;
                        month: string;
                        spent_eur: number;
                        remaining_eur: number | null;
                        since: string | null;
                        /** @enum {string} */
                        number_billing: "card" | "credit_line" | "none";
                    };
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    setMessageBudget: {
        parameters: {
            query?: never;
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    amount_eur: number;
                };
            };
        };
        responses: {
            /** @description Success. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        amount_eur: number | null;
                        month: string;
                        spent_eur: number;
                        remaining_eur: number | null;
                        since: string | null;
                        /** @enum {string} */
                        number_billing: "card" | "credit_line" | "none";
                    };
                };
            };
            /** @description Error: invalid_body. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked, budget_raise_forbidden. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    listTemplates: {
        parameters: {
            query?: never;
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        templates: {
                            name: string;
                            language: string;
                            /** @enum {string} */
                            category: "marketing" | "utility";
                            /** @enum {string} */
                            header: "none" | "text" | "image" | "video" | "document";
                            /** @description true: every send must carry the PDF of its recipient (recipients[0].document, one recipient per call), or it is refused. */
                            perRecipientDocument: boolean;
                            variables: {
                                position: number;
                                source: ({
                                    /** @constant */
                                    type: "field";
                                    key: string;
                                } | {
                                    /** @constant */
                                    type: "attribute";
                                    /** @enum {string} */
                                    key: "name" | "phone" | "bsuid" | "wa_id";
                                } | {
                                    /** @constant */
                                    type: "now";
                                } | {
                                    /** @constant */
                                    type: "literal";
                                    value: string;
                                } | {
                                    /** @constant */
                                    type: "variable";
                                    key: string;
                                }) | null;
                            }[];
                        }[];
                    };
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: meta_auth_failed. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: meta_rejected. */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    createTemplate: {
        parameters: {
            query?: never;
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    name: string;
                    language: string;
                    /** @enum {string} */
                    category: "UTILITY" | "MARKETING";
                    /** @constant */
                    parameter_format?: "POSITIONAL";
                    components: ({
                        /** @constant */
                        type: "HEADER";
                        /** @enum {string} */
                        format: "TEXT" | "IMAGE" | "VIDEO" | "DOCUMENT";
                        text?: string;
                        example?: {
                            header_url?: string[];
                            header_handle?: unknown;
                        };
                    } | {
                        /** @constant */
                        type: "BODY";
                        text: string;
                        example?: {
                            body_text: string[][];
                        };
                    } | {
                        /** @constant */
                        type: "FOOTER";
                        text: string;
                    } | {
                        /** @constant */
                        type: "BUTTONS";
                        buttons: ({
                            /** @constant */
                            type: "QUICK_REPLY";
                            text: string;
                        } | {
                            /** @constant */
                            type: "URL";
                            text: string;
                            /** Format: uri */
                            url: string;
                        })[];
                    })[];
                    /** @description The validity period in seconds: past it, WhatsApp abandons a message it could not deliver. UTILITY: 30 to 43200 (12 hours), or -1 for 30 days, the default. MARKETING: 43200 (12 hours) to 2592000 (30 days, the default). Omitted or null: none is sent, and Meta applies its default. */
                    message_send_ttl_seconds?: number | null;
                    /** @description DOCUMENT header only. true: every send of this template must carry the PDF of its recipient (recipients[0].document of POST /v1/sends), and the sample file given here is never sent. Not sent to Meta. */
                    perRecipientDocument?: boolean;
                };
            };
        };
        responses: {
            /** @description Success. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        name: string;
                        language: string;
                        category: string;
                        status: string;
                        /** @description Whether the template is marked "one document per recipient", as recorded. false after asking for it: set it with PATCH /v1/templates/{name}. */
                        perRecipientDocument: boolean;
                    };
                };
            };
            /** @description Error: invalid_body. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: meta_auth_failed, no_whatsapp_number. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: invalid_header_media, template_rejected, meta_rejected. */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    getTemplateStatus: {
        parameters: {
            query?: {
                language?: string;
            };
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path: {
                name: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        name: string;
                        languages: {
                            language: string;
                            status: string;
                            category: string | null;
                            rejectedReason: string | null;
                        }[];
                    };
                };
            };
            /** @description Error: invalid_body. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: template_not_found, client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: meta_auth_failed, no_whatsapp_number. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: meta_rejected. */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    setTemplatePerRecipientDocument: {
        parameters: {
            query?: never;
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path: {
                name: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    language: string;
                    /** @description true: every send of this template must carry the PDF of its recipient. false: the template’s own file is sent again. */
                    perRecipientDocument: boolean;
                };
            };
        };
        responses: {
            /** @description Success. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        name: string;
                        language: string;
                        perRecipientDocument: boolean;
                    };
                };
            };
            /** @description Error: invalid_body. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: template_not_found, client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: meta_auth_failed, no_whatsapp_number. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: template_rejected, meta_rejected. */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    listScenarios: {
        parameters: {
            query?: never;
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        scenarios: {
                            code: string | null;
                            name: string;
                            opening: ("whatsapp_template" | "whatsapp_session" | "rcs") | null;
                            openingTemplate: {
                                name: string;
                                language: string;
                            } | null;
                            entryNode: string | null;
                            publishedAt: string | null;
                        }[];
                    };
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    createScenario: {
        parameters: {
            query?: never;
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @description Unique in the workspace, case-insensitive. */
                    nom: string;
                    entree: {
                        template: {
                            /** @description An APPROVED template of the workspace. */
                            nom: string;
                            /** @description Its language code, e.g. fr or en_US. */
                            langue: string;
                            /** @description Position ({{1}} is "1") to source. Absent: the field associations set in the console. */
                            variables?: {
                                [key: string]: {
                                    champ: string;
                                } | {
                                    /** @description No line break, no tab, at most four spaces in a row (Meta refuses them at every send). */
                                    texte: string;
                                } | {
                                    /** @enum {string} */
                                    attribut: "name" | "phone";
                                };
                            };
                            /** @description Only for a template with a DOCUMENT header: the PDF every contact receives, in place of the sample file of the template. Absent: that sample file is sent. */
                            document?: {
                                /** @description A public https address ending in .pdf, read once now to check it (16 MB at most, 5 MB for an image, no redirect), then kept up to 7 days once sent: to change the file, give it a new address, and never a signed link that expires. A PDF of the media library keeps its name on the phone, any other arrives as document.pdf. */
                                url: string;
                            };
                        };
                        /** @description One branch per QUICK_REPLY button of the template, named by its exact text; every quick reply needs one. */
                        boutons?: {
                            texte: string;
                            /** @description Another step, of the same shape as entree: exactly one of template, message, agent, humain, vers_mba, question, action, attente, formulaire, extraire, email, appel_api, fonction_js, condition, rcs. */
                            suite: {
                                [key: string]: unknown;
                            };
                        }[];
                        /** @description The contact writes instead of tapping a button. Only for a template with at least one button that carries a label, of any kind (a quick reply, a link, a phone number). */
                        autre_reponse?: {
                            [key: string]: unknown;
                        };
                        /** @description Meta could not deliver the template (failed status): the fallback step, e.g. a free message, an AI agent or { "humain": {} }. */
                        si_echec?: {
                            [key: string]: unknown;
                        };
                        /** @description The contact tapped a LINK (URL) button of the template: one branch per link button, named by its exact text, each optional. Only a link our redirection tracks wakes it (a template created in the console or through the API); a click does not reopen the 24-hour window. */
                        si_clic?: {
                            texte: string;
                            /** @description Another step, of the same shape as entree: exactly one of template, message, agent, humain, vers_mba, question, action, attente, formulaire, extraire, email, appel_api, fonction_js, condition, rcs. */
                            suite: {
                                [key: string]: unknown;
                            };
                        }[];
                    } | {
                        message: {
                            /** @description 4096 characters; 1024 with a file, quick replies or a link button. */
                            texte: string;
                            fichier?: {
                                /** @description A public https address: JPEG, PNG or GIF image, MP4 video, PDF, read once now to check it (16 MB at most, 5 MB for an image, no redirect), then kept up to 7 days once sent: to change the file, give it a new address, and never a signed link that expires. */
                                url: string;
                            };
                            /** @description ONE link button instead of quick replies (Meta sends one or the other): a message to a contact who has just written, e.g. a booking link, with no template, no Meta review and no consent to attest. The message does not wait: its next step is suite. */
                            lien?: {
                                /** @description The label of the button. */
                                texte: string;
                                /** @description The http or https address the button opens, written in full: no {{variable}}. With the Calendly integration connected, a Calendly booking link also gets what attaches the booking to the contact. */
                                url: string;
                            };
                        };
                        /** @description Up to 3 quick replies, distinct, in the order the contact sees them; never with lien. */
                        reponses?: {
                            texte: string;
                            /** @description Another step, of the same shape as entree: exactly one of template, message, agent, humain, vers_mba, question, action, attente, formulaire, extraire, email, appel_api, fonction_js, condition, rcs. */
                            suite: {
                                [key: string]: unknown;
                            };
                        }[];
                        /** @description With quick replies: the contact writes instead of tapping. */
                        autre_reponse?: {
                            [key: string]: unknown;
                        };
                        /** @description Without quick replies (a plain message, or one with lien): the step played right after (the message does not wait). */
                        suite?: {
                            [key: string]: unknown;
                        };
                    } | {
                        /** @description An active AI agent of the workspace; it holds the conversation and leaves it through one of its outputs. Without any output key, as before: its stop rules, the hand-over to a human and no reply end the scenario, no source, the cap and a failure go to the team. */
                        agent: {
                            /** Format: uuid */
                            agent_id: string;
                        };
                        /** @description The stop rules followed, each once, with their step. Given (even empty), the outputs are wired as in the console: an output not given leads nowhere, the platform handles it (the team; for no reply, the workspace's responder; after the hand-over, the agent's own escalation). */
                        sorties?: {
                            /** @description The code of a stop rule of the agent (get_agent), never humain, sans_source, plafond or echec. */
                            code: string;
                            /** @description Another step, of the same shape as entree: exactly one of template, message, agent, humain, vers_mba, question, action, attente, formulaire, extraire, email, appel_api, fonction_js, condition, rcs. */
                            suite: {
                                [key: string]: unknown;
                            };
                        }[];
                        /** @description With sorties: the agent handed over to a human. */
                        si_humain?: {
                            [key: string]: unknown;
                        };
                        /** @description With sorties: the contact stopped answering within the agent's delay. */
                        sans_reponse?: {
                            [key: string]: unknown;
                        };
                        /** @description With sorties: the agent found no source to answer. */
                        sans_source?: {
                            [key: string]: unknown;
                        };
                        /** @description With sorties: turns, tool calls or budget exhausted. */
                        si_plafond?: {
                            [key: string]: unknown;
                        };
                        /** @description With sorties: the model or a send failed. */
                        si_echec?: {
                            [key: string]: unknown;
                        };
                    } | {
                        /** @description Hands the conversation to the team; it ends the scenario. With membre or groupe (never both), it goes to that member or group; without either, to the shared pool. */
                        humain: {
                            /**
                             * Format: uuid
                             * @description A member of the workspace (list_members): the conversation is assigned to them.
                             */
                            membre?: string;
                            /**
                             * Format: uuid
                             * @description A group of the workspace (list_groups, Business and Enterprise plans): its rule picks who takes the conversation, or the group keeps it.
                             */
                            groupe?: string;
                        };
                    } | {
                        /** @description Hands the conversation to Meta's agent (the "Send to MBA" block, nothing to set): it ends the scenario, and the agent answers the contact's last message at once, whoever answers the workspace. Switched off (get_meta_agent), the conversation goes to the team instead. */
                        vers_mba: Record<string, never>;
                    } | {
                        question: {
                            /** @description The question sent to the contact, who answers it. */
                            texte: string;
                            /** @description A field of the workspace: the written answer is stored in it. */
                            champ?: string;
                            /** @description With a menu only: the label of the button that opens the list. */
                            bouton?: string;
                            /** @description With a menu and champ only: true stores the title of the chosen line in the field. */
                            ranger_choix?: boolean;
                            /** @description The question waits for a file of one of these types, whatever the way it is sent (a photo sent as a document is a photo): fichier_recu is then played. champ receives a dated mention, never the file; an API call placed after sends that field as a link to the file, valid 15 minutes. */
                            fichiers_attendus?: ("photo" | "pdf" | "document" | "video" | "vocal")[];
                            /** @description No answer after this delay (30 days at most): sans_reponse is played. Absent: the question waits with no end. */
                            sans_reponse_apres?: {
                                valeur: number;
                                /** @enum {string} */
                                unite: "minutes" | "hours" | "days";
                            };
                        };
                        /** @description A WhatsApp list of up to 10 lines with distinct titles; every line needs its step. */
                        menu?: {
                            titre: string;
                            description?: string;
                            /** @description Another step, of the same shape as entree: exactly one of template, message, agent, humain, vers_mba, question, action, attente, formulaire, extraire, email, appel_api, fonction_js, condition, rcs. */
                            suite: {
                                [key: string]: unknown;
                            };
                        }[];
                        /** @description Required with fichiers_attendus, refused without: the step played when a file of an expected type arrives. */
                        fichier_recu?: {
                            [key: string]: unknown;
                        };
                        /** @description With a menu: the contact writes instead of choosing a line. */
                        autre_reponse?: {
                            [key: string]: unknown;
                        };
                        /** @description Without a menu: the step played after the answer; with fichiers_attendus, when the contact writes or sends a file of another type. */
                        suite?: {
                            [key: string]: unknown;
                        };
                        /** @description Required with sans_reponse_apres, refused without: the step played when the delay runs out (a reminder, the team). */
                        sans_reponse?: {
                            [key: string]: unknown;
                        };
                    } | {
                        /** @description Operations played in order, never the contact's consent: add a tag, remove tags, give a field a value (written, or the date or the last input), clear fields, write the contact row in a Google Sheet. */
                        action: ({
                            /** @description Adds this tag to the contact. */
                            etiquette: string;
                        } | {
                            retirer_etiquettes: string[];
                        } | {
                            /** @description A field of the workspace. */
                            champ: string;
                            /** @description Its value, as text, matching the field type. */
                            valeur: string;
                        } | {
                            /** @description A field of the workspace, not a JSON field. */
                            champ: string;
                            /**
                             * @description maintenant: the date and time the contact reaches the step, in the workspace time zone; derniere_saisie: the last message the contact wrote (empty if none).
                             * @enum {string}
                             */
                            remplir_avec: "maintenant" | "derniere_saisie";
                        } | {
                            vider_champs: string[];
                        } | {
                            /** @description Writes the contact row in a Google Sheet (Pro plan and above): the headers come from get_google_sheets_state. */
                            ecrire_sheet: {
                                /** @description The id of a Sheet picked in the workspace (get_google_sheets_state, sheets[].id). */
                                sheet: string;
                                /** @description The tab, by its name (get_google_sheets_state with spreadsheet_id: tabs[].tab). */
                                onglet: string;
                                /**
                                 * @description mettre_a_jour_ou_ajouter (default): the contact row, or a new one; ajouter: a new row on every pass; mettre_a_jour: the contact row only, nothing if none.
                                 * @enum {string}
                                 */
                                mode?: "ajouter" | "mettre_a_jour_ou_ajouter" | "mettre_a_jour";
                                /** @description The header of the column that holds the phone: always written, it finds the contact row. */
                                colonne_telephone: string;
                                /** @description For a Sheet shared by several workspaces: the header of the column that holds the workspace name; the row is found by phone AND workspace. */
                                colonne_espace?: string;
                                /** @description One entry per header of the first row of the tab, matched by its text. */
                                colonnes: ({
                                    entete: string;
                                    /** @description A field of the workspace. */
                                    champ: string;
                                } | {
                                    entete: string;
                                    /**
                                     * @description telephone, date_ecriture (date and time of the write, workspace time zone), resume (summary of the last conversation analysis), nom_espace.
                                     * @enum {string}
                                     */
                                    valeur_calculee: "telephone" | "date_ecriture" | "resume" | "nom_espace";
                                } | {
                                    entete: string;
                                    /** @description A fixed text; empty clears the cell. */
                                    texte: string;
                                })[];
                            };
                        })[];
                        /** @description The step played right after. */
                        suite?: {
                            [key: string]: unknown;
                        };
                    } | {
                        /** @description Pauses the scenario, then plays suite. A wait of 24 hours or more (a date and business hours count as such) closes the WhatsApp window: only a template reaches the contact after it. Refused before the first send. */
                        attente: {
                            /** @description A whole number: 59 seconds at most in seconds, 30 days at most in all. */
                            valeur: number;
                            /** @enum {string} */
                            unite: "seconds" | "minutes" | "hours" | "days";
                        } | {
                            /** @description A wall-clock date and time in the workspace time zone, YYYY-MM-DDTHH:MM, at most 30 days after the write (refused beyond: the engine wakes a contact after 30 days). Already past: nobody waits. */
                            date: string;
                        } | {
                            /**
                             * @description Until the next business hours of the workspace; no wait within them.
                             * @constant
                             */
                            heures_ouvrees: true;
                        };
                        /** @description The step played when the wait ends. */
                        suite?: {
                            [key: string]: unknown;
                        };
                    } | {
                        /** @description Sends the form within the 24-hour window and waits; the answers are saved as the form says. */
                        formulaire: {
                            /** @description A PUBLISHED WhatsApp form of the workspace (its Meta id, digits). */
                            formulaire_id: string;
                            /** @description The message text above the button. Absent: "Formulaire : <form name>". */
                            texte?: string;
                            /** @description The label of the button that opens the form. Absent: "Envoyer". */
                            bouton?: string;
                        };
                        /** @description The contact sent the form back. Absent: a sent-back form also takes autre_reponse. */
                        si_rempli?: {
                            [key: string]: unknown;
                        };
                        /** @description The contact writes instead. */
                        autre_reponse?: {
                            [key: string]: unknown;
                        };
                    } | {
                        /** @description Reads the JSON field and stores values in other fields. A missing path, or an empty or non-JSON source, EMPTIES the target field. */
                        extraire: {
                            /** @description A JSON field of the workspace, where an API call stores its answer. */
                            source: string;
                            lignes: {
                                /** @description Keys and ranks: order.status, items[0].name, items[-1] (the last); empty: the whole JSON. */
                                chemin: string;
                                /** @description The field that receives the value. */
                                champ: string;
                                /**
                                 * @description valeur (default): the value found; nombre: the number of items of the list found.
                                 * @enum {string}
                                 */
                                prendre?: "valeur" | "nombre";
                            }[];
                        };
                        /** @description The step played right after. */
                        suite?: {
                            [key: string]: unknown;
                        };
                    } | {
                        /** @description Sends the email and goes on without waiting; a failure is logged and never stops the journey. Needs the email feature of the plan. */
                        email: {
                            /**
                             * Format: uuid
                             * @description A mailbox of the workspace (its id).
                             */
                            boite: string;
                            /**
                             * Format: uuid
                             * @description An email template of the workspace (its id); its {{field}} variables take the contact's values.
                             */
                            modele: string;
                            /** @description Distinct recipients: the first in To, the others in Bcc. An address that resolves to nothing is skipped. */
                            destinataires: ({
                                /** @description A written email address. */
                                adresse: string;
                            } | {
                                /** @description A field of the contact holding an address, e.g. email; never name or wa_id. */
                                champ: string;
                            })[];
                        };
                        /** @description The step played right after. */
                        suite?: {
                            [key: string]: unknown;
                        };
                    } | {
                        /** @description Runs the call and goes on without waiting; a failure empties the field. The variables the call declares from the contact record leave with it. */
                        appel_api: {
                            /**
                             * Format: uuid
                             * @description A call declared in the workspace's API connectors (its id): its address, method, variables and body live there.
                             */
                            appel_id: string;
                            /** @description A field of the workspace where the answer is stored (a JSON field receives it whole). Absent: the call only sends. */
                            champ?: string;
                        };
                        /** @description The step played right after. */
                        suite?: {
                            [key: string]: unknown;
                        };
                    } | {
                        /** @description Transforms a value in a sandbox without network, in 200 ms at most; test_js_function tries it. */
                        fonction_js: {
                            /** @description The body of a function that receives the value read and returns the result (return is required). */
                            code: string;
                            /** @description The field read, or now for the date and time of the passage. */
                            source: string;
                            /** @description The field that receives the result; a failure empties it. */
                            champ: string;
                        };
                        /** @description The step played right after. */
                        suite?: {
                            [key: string]: unknown;
                        };
                    } | {
                        /** @description Groups of conditions tested top to bottom: the contact takes the FIRST true one, otherwise sinon. Plays at once, waits for nothing. */
                        condition: {
                            /** @description The name shown on its output. Absent: "Si réunie" for the first, "Famille N" otherwise. */
                            nom?: string;
                            /**
                             * @description all (default): every condition is true; any: at least one is. With no condition, all is always true and any never.
                             * @enum {string}
                             */
                            combiner?: "all" | "any";
                            clauses: ({
                                /** @description A field of the workspace, name, phone or bsuid, or a system field: systeme:dernier_message_recu, systeme:langue_detectee, systeme:pays, systeme:statut_conversation. */
                                champ: string;
                                /** @description By field type, as in the console: text contains, not_contains, eq, not_empty, empty; number eq, neq, lt, lte, gt, gte, not_empty, empty; yes/no is_true, is_false; JSON not_empty, empty, contains; date and systeme:dernier_message_recu after, before, older_than, newer_than, not_empty, empty; systeme:langue_detectee is, is_not, not_empty, empty; systeme:pays is_one_of; systeme:statut_conversation is, is_not (is: the conversation carries this status, among others). */
                                operateur: string;
                                /** @description The value compared as written (a number for a number comparison); for before and after, now or YYYY-MM-DDTHH:MM in the workspace time zone; for a language, its two-letter code; for the conversation status, one of a_traiter, en_attente, traitee, urgente, signalee, archivee. Absent for empty, not_empty, is_true, is_false. */
                                valeur?: string;
                                /** @description systeme:pays only: two-letter country codes (FR), from the contact's number. */
                                valeurs?: string[];
                                /** @description older_than and newer_than only: 3650 days at most. */
                                duree?: {
                                    valeur: number;
                                    /** @enum {string} */
                                    unite: "minutes" | "hours" | "days";
                                };
                            } | {
                                /**
                                 * @description A field of the latest conversation analysis.
                                 * @enum {string}
                                 */
                                analyse: "analyse_intention" | "analyse_sentiment" | "analyse_satisfaction" | "analyse_urgence" | "analyse_resolue" | "analyse_traitee_par" | "analyse_action" | "analyse_le";
                                /** @description As the field allows: analyse_intention: in, empty, not_empty (valeur: codes separated by commas among demande_devis, sav, reclamation, information, prise_rdv, achat, suivi_commande, retour, autre); analyse_sentiment: in, empty, not_empty (valeur: codes separated by commas among positif, neutre, negatif); analyse_satisfaction: gte, lte, empty, not_empty (valeur: a score from 0 to 10); analyse_urgence: gte, lte, empty, not_empty (valeur: a score from 0 to 10); analyse_resolue: is_true, is_false, empty, not_empty; analyse_traitee_par: in, empty, not_empty (valeur: codes separated by commas among humain, automatise, mba); analyse_action: in, empty, not_empty (valeur: codes separated by commas among creer_devis, rappeler, relancer, escalader, aucune); analyse_le: newer_than_days, empty, not_empty (valeur: 1 to 3650 days). */
                                operateur: string;
                                /** @description Absent for empty, not_empty, is_true and is_false. */
                                valeur?: string;
                            } | {
                                /** @description A tag, without surrounding spaces. */
                                etiquette: string;
                                /** @enum {string} */
                                operateur: "has" | "not_has";
                            } | {
                                /** @enum {string} */
                                jour: "is_weekday" | "is_weekend" | "is_one_of";
                                /** @description With is_one_of only: 0 (Sunday) to 6 (Saturday), distinct. */
                                jours?: number[];
                            } | {
                                /**
                                 * @description The business hours of the workspace.
                                 * @enum {string}
                                 */
                                heures_ouvrees: "within" | "outside";
                            } | {
                                /** @description HH:MM, in the workspace time zone. */
                                heure: string;
                                /** @enum {string} */
                                operateur: "before" | "after";
                            } | {
                                /** @enum {string} */
                                coordonnees: "has_phone" | "has_email" | "has_bsuid";
                            })[];
                            /** @description The step played when this group is the first true one. Absent: the scenario ends there. */
                            suite?: {
                                [key: string]: unknown;
                            };
                        }[];
                        /** @description No group is true. Absent: the scenario ends there. */
                        sinon?: {
                            [key: string]: unknown;
                        };
                    } | {
                        /** @description An RCS message (the "RCS message" block), sent through the RCS channel of the workspace (Enterprise plan). A carousel stays in the console. */
                        rcs: {
                            /** @description 3072 characters; 2000 with an image. A {{field}} is filled from the contact's record. */
                            texte: string;
                            /** @description The https address of a JPEG, PNG or GIF header image, which makes the message a card. */
                            image?: string;
                            /** @description Up to 11 buttons (4 with an image), in the order the contact sees them; two reply buttons never with the same text. */
                            boutons?: ({
                                /** @constant */
                                kind: "reply";
                                text: string;
                            } | {
                                /** @constant */
                                kind: "openUrl";
                                text: string;
                                /** Format: uri */
                                url: string;
                            } | {
                                /** @constant */
                                kind: "dial";
                                text: string;
                                phoneNumber: string;
                            } | {
                                /** @constant */
                                kind: "calendar";
                                text: string;
                                title: string;
                                description?: string;
                                startAt: string;
                                endAt: string;
                            } | {
                                /** @constant */
                                kind: "showLocation";
                                text: string;
                                latitude: number;
                                longitude: number;
                                label?: string;
                            } | {
                                /** @constant */
                                kind: "requestLocation";
                                text: string;
                            })[];
                        };
                        /** @description One per reply button, texte being its exact text; every reply button needs one (if need be { "humain": {} }). */
                        reponses?: {
                            texte: string;
                            /** @description Another step, of the same shape as entree: exactly one of template, message, agent, humain, vers_mba, question, action, attente, formulaire, extraire, email, appel_api, fonction_js, condition, rcs. */
                            suite: {
                                [key: string]: unknown;
                            };
                        }[];
                        /** @description RCS cannot reach the contact (a phone without RCS, a message not delivered): most often a WhatsApp template in its place. */
                        si_injoignable?: {
                            [key: string]: unknown;
                        };
                        /** @description Without reply buttons, the step once the message is delivered; with them, the step when the contact writes instead of tapping. */
                        suite?: {
                            [key: string]: unknown;
                        };
                    };
                };
            };
        };
        responses: {
            /** @description Success. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        /** @description The scn_ code, usable wherever a scenario is designated. */
                        code: string;
                        nom: string;
                        /**
                         * @description Only api scenarios can be replaced or deleted through the API.
                         * @enum {string}
                         */
                        origine: "console" | "api";
                        /** @description The nod_ code of the entry step: POST /v1/sends targets it for a scenario that opens with a message. */
                        entreeCode: string | null;
                        /** @description The recipe, read back from what is published. */
                        recette: {
                            nom: string;
                            entree: {
                                [key: string]: unknown;
                            };
                        };
                        /** @description Send it back in If-Match to replace the scenario. */
                        empreinte: string;
                        ouverture: ("whatsapp_template" | "whatsapp_session" | "rcs") | null;
                    };
                };
            };
            /** @description Error: invalid_body. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: plan_feature_unavailable. */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: template_not_found, client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: scenario_name_taken. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: template_not_approved, unsendable_target, template_button_unknown, quick_reply_unwired, agent_unavailable, field_unknown, file_refused. */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    getScenario: {
        parameters: {
            query?: never;
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path: {
                scenarioId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        /** @description The scn_ code, usable wherever a scenario is designated. */
                        code: string;
                        nom: string;
                        /**
                         * @description Only api scenarios can be replaced or deleted through the API.
                         * @enum {string}
                         */
                        origine: "console" | "api";
                        /** @description The nod_ code of the entry step: POST /v1/sends targets it for a scenario that opens with a message. */
                        entreeCode: string | null;
                        /** @description The recipe, read back from what is published. */
                        recette: {
                            nom: string;
                            entree: {
                                [key: string]: unknown;
                            };
                        };
                        /** @description Send it back in If-Match to replace the scenario. */
                        empreinte: string;
                        ouverture: ("whatsapp_template" | "whatsapp_session" | "rcs") | null;
                    };
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: plan_feature_unavailable. */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: scenario_not_found, client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: scenario_not_describable. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    replaceScenario: {
        parameters: {
            query?: never;
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path: {
                scenarioId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @description Unique in the workspace, case-insensitive. */
                    nom: string;
                    entree: {
                        template: {
                            /** @description An APPROVED template of the workspace. */
                            nom: string;
                            /** @description Its language code, e.g. fr or en_US. */
                            langue: string;
                            /** @description Position ({{1}} is "1") to source. Absent: the field associations set in the console. */
                            variables?: {
                                [key: string]: {
                                    champ: string;
                                } | {
                                    /** @description No line break, no tab, at most four spaces in a row (Meta refuses them at every send). */
                                    texte: string;
                                } | {
                                    /** @enum {string} */
                                    attribut: "name" | "phone";
                                };
                            };
                            /** @description Only for a template with a DOCUMENT header: the PDF every contact receives, in place of the sample file of the template. Absent: that sample file is sent. */
                            document?: {
                                /** @description A public https address ending in .pdf, read once now to check it (16 MB at most, 5 MB for an image, no redirect), then kept up to 7 days once sent: to change the file, give it a new address, and never a signed link that expires. A PDF of the media library keeps its name on the phone, any other arrives as document.pdf. */
                                url: string;
                            };
                        };
                        /** @description One branch per QUICK_REPLY button of the template, named by its exact text; every quick reply needs one. */
                        boutons?: {
                            texte: string;
                            /** @description Another step, of the same shape as entree: exactly one of template, message, agent, humain, vers_mba, question, action, attente, formulaire, extraire, email, appel_api, fonction_js, condition, rcs. */
                            suite: {
                                [key: string]: unknown;
                            };
                        }[];
                        /** @description The contact writes instead of tapping a button. Only for a template with at least one button that carries a label, of any kind (a quick reply, a link, a phone number). */
                        autre_reponse?: {
                            [key: string]: unknown;
                        };
                        /** @description Meta could not deliver the template (failed status): the fallback step, e.g. a free message, an AI agent or { "humain": {} }. */
                        si_echec?: {
                            [key: string]: unknown;
                        };
                        /** @description The contact tapped a LINK (URL) button of the template: one branch per link button, named by its exact text, each optional. Only a link our redirection tracks wakes it (a template created in the console or through the API); a click does not reopen the 24-hour window. */
                        si_clic?: {
                            texte: string;
                            /** @description Another step, of the same shape as entree: exactly one of template, message, agent, humain, vers_mba, question, action, attente, formulaire, extraire, email, appel_api, fonction_js, condition, rcs. */
                            suite: {
                                [key: string]: unknown;
                            };
                        }[];
                    } | {
                        message: {
                            /** @description 4096 characters; 1024 with a file, quick replies or a link button. */
                            texte: string;
                            fichier?: {
                                /** @description A public https address: JPEG, PNG or GIF image, MP4 video, PDF, read once now to check it (16 MB at most, 5 MB for an image, no redirect), then kept up to 7 days once sent: to change the file, give it a new address, and never a signed link that expires. */
                                url: string;
                            };
                            /** @description ONE link button instead of quick replies (Meta sends one or the other): a message to a contact who has just written, e.g. a booking link, with no template, no Meta review and no consent to attest. The message does not wait: its next step is suite. */
                            lien?: {
                                /** @description The label of the button. */
                                texte: string;
                                /** @description The http or https address the button opens, written in full: no {{variable}}. With the Calendly integration connected, a Calendly booking link also gets what attaches the booking to the contact. */
                                url: string;
                            };
                        };
                        /** @description Up to 3 quick replies, distinct, in the order the contact sees them; never with lien. */
                        reponses?: {
                            texte: string;
                            /** @description Another step, of the same shape as entree: exactly one of template, message, agent, humain, vers_mba, question, action, attente, formulaire, extraire, email, appel_api, fonction_js, condition, rcs. */
                            suite: {
                                [key: string]: unknown;
                            };
                        }[];
                        /** @description With quick replies: the contact writes instead of tapping. */
                        autre_reponse?: {
                            [key: string]: unknown;
                        };
                        /** @description Without quick replies (a plain message, or one with lien): the step played right after (the message does not wait). */
                        suite?: {
                            [key: string]: unknown;
                        };
                    } | {
                        /** @description An active AI agent of the workspace; it holds the conversation and leaves it through one of its outputs. Without any output key, as before: its stop rules, the hand-over to a human and no reply end the scenario, no source, the cap and a failure go to the team. */
                        agent: {
                            /** Format: uuid */
                            agent_id: string;
                        };
                        /** @description The stop rules followed, each once, with their step. Given (even empty), the outputs are wired as in the console: an output not given leads nowhere, the platform handles it (the team; for no reply, the workspace's responder; after the hand-over, the agent's own escalation). */
                        sorties?: {
                            /** @description The code of a stop rule of the agent (get_agent), never humain, sans_source, plafond or echec. */
                            code: string;
                            /** @description Another step, of the same shape as entree: exactly one of template, message, agent, humain, vers_mba, question, action, attente, formulaire, extraire, email, appel_api, fonction_js, condition, rcs. */
                            suite: {
                                [key: string]: unknown;
                            };
                        }[];
                        /** @description With sorties: the agent handed over to a human. */
                        si_humain?: {
                            [key: string]: unknown;
                        };
                        /** @description With sorties: the contact stopped answering within the agent's delay. */
                        sans_reponse?: {
                            [key: string]: unknown;
                        };
                        /** @description With sorties: the agent found no source to answer. */
                        sans_source?: {
                            [key: string]: unknown;
                        };
                        /** @description With sorties: turns, tool calls or budget exhausted. */
                        si_plafond?: {
                            [key: string]: unknown;
                        };
                        /** @description With sorties: the model or a send failed. */
                        si_echec?: {
                            [key: string]: unknown;
                        };
                    } | {
                        /** @description Hands the conversation to the team; it ends the scenario. With membre or groupe (never both), it goes to that member or group; without either, to the shared pool. */
                        humain: {
                            /**
                             * Format: uuid
                             * @description A member of the workspace (list_members): the conversation is assigned to them.
                             */
                            membre?: string;
                            /**
                             * Format: uuid
                             * @description A group of the workspace (list_groups, Business and Enterprise plans): its rule picks who takes the conversation, or the group keeps it.
                             */
                            groupe?: string;
                        };
                    } | {
                        /** @description Hands the conversation to Meta's agent (the "Send to MBA" block, nothing to set): it ends the scenario, and the agent answers the contact's last message at once, whoever answers the workspace. Switched off (get_meta_agent), the conversation goes to the team instead. */
                        vers_mba: Record<string, never>;
                    } | {
                        question: {
                            /** @description The question sent to the contact, who answers it. */
                            texte: string;
                            /** @description A field of the workspace: the written answer is stored in it. */
                            champ?: string;
                            /** @description With a menu only: the label of the button that opens the list. */
                            bouton?: string;
                            /** @description With a menu and champ only: true stores the title of the chosen line in the field. */
                            ranger_choix?: boolean;
                            /** @description The question waits for a file of one of these types, whatever the way it is sent (a photo sent as a document is a photo): fichier_recu is then played. champ receives a dated mention, never the file; an API call placed after sends that field as a link to the file, valid 15 minutes. */
                            fichiers_attendus?: ("photo" | "pdf" | "document" | "video" | "vocal")[];
                            /** @description No answer after this delay (30 days at most): sans_reponse is played. Absent: the question waits with no end. */
                            sans_reponse_apres?: {
                                valeur: number;
                                /** @enum {string} */
                                unite: "minutes" | "hours" | "days";
                            };
                        };
                        /** @description A WhatsApp list of up to 10 lines with distinct titles; every line needs its step. */
                        menu?: {
                            titre: string;
                            description?: string;
                            /** @description Another step, of the same shape as entree: exactly one of template, message, agent, humain, vers_mba, question, action, attente, formulaire, extraire, email, appel_api, fonction_js, condition, rcs. */
                            suite: {
                                [key: string]: unknown;
                            };
                        }[];
                        /** @description Required with fichiers_attendus, refused without: the step played when a file of an expected type arrives. */
                        fichier_recu?: {
                            [key: string]: unknown;
                        };
                        /** @description With a menu: the contact writes instead of choosing a line. */
                        autre_reponse?: {
                            [key: string]: unknown;
                        };
                        /** @description Without a menu: the step played after the answer; with fichiers_attendus, when the contact writes or sends a file of another type. */
                        suite?: {
                            [key: string]: unknown;
                        };
                        /** @description Required with sans_reponse_apres, refused without: the step played when the delay runs out (a reminder, the team). */
                        sans_reponse?: {
                            [key: string]: unknown;
                        };
                    } | {
                        /** @description Operations played in order, never the contact's consent: add a tag, remove tags, give a field a value (written, or the date or the last input), clear fields, write the contact row in a Google Sheet. */
                        action: ({
                            /** @description Adds this tag to the contact. */
                            etiquette: string;
                        } | {
                            retirer_etiquettes: string[];
                        } | {
                            /** @description A field of the workspace. */
                            champ: string;
                            /** @description Its value, as text, matching the field type. */
                            valeur: string;
                        } | {
                            /** @description A field of the workspace, not a JSON field. */
                            champ: string;
                            /**
                             * @description maintenant: the date and time the contact reaches the step, in the workspace time zone; derniere_saisie: the last message the contact wrote (empty if none).
                             * @enum {string}
                             */
                            remplir_avec: "maintenant" | "derniere_saisie";
                        } | {
                            vider_champs: string[];
                        } | {
                            /** @description Writes the contact row in a Google Sheet (Pro plan and above): the headers come from get_google_sheets_state. */
                            ecrire_sheet: {
                                /** @description The id of a Sheet picked in the workspace (get_google_sheets_state, sheets[].id). */
                                sheet: string;
                                /** @description The tab, by its name (get_google_sheets_state with spreadsheet_id: tabs[].tab). */
                                onglet: string;
                                /**
                                 * @description mettre_a_jour_ou_ajouter (default): the contact row, or a new one; ajouter: a new row on every pass; mettre_a_jour: the contact row only, nothing if none.
                                 * @enum {string}
                                 */
                                mode?: "ajouter" | "mettre_a_jour_ou_ajouter" | "mettre_a_jour";
                                /** @description The header of the column that holds the phone: always written, it finds the contact row. */
                                colonne_telephone: string;
                                /** @description For a Sheet shared by several workspaces: the header of the column that holds the workspace name; the row is found by phone AND workspace. */
                                colonne_espace?: string;
                                /** @description One entry per header of the first row of the tab, matched by its text. */
                                colonnes: ({
                                    entete: string;
                                    /** @description A field of the workspace. */
                                    champ: string;
                                } | {
                                    entete: string;
                                    /**
                                     * @description telephone, date_ecriture (date and time of the write, workspace time zone), resume (summary of the last conversation analysis), nom_espace.
                                     * @enum {string}
                                     */
                                    valeur_calculee: "telephone" | "date_ecriture" | "resume" | "nom_espace";
                                } | {
                                    entete: string;
                                    /** @description A fixed text; empty clears the cell. */
                                    texte: string;
                                })[];
                            };
                        })[];
                        /** @description The step played right after. */
                        suite?: {
                            [key: string]: unknown;
                        };
                    } | {
                        /** @description Pauses the scenario, then plays suite. A wait of 24 hours or more (a date and business hours count as such) closes the WhatsApp window: only a template reaches the contact after it. Refused before the first send. */
                        attente: {
                            /** @description A whole number: 59 seconds at most in seconds, 30 days at most in all. */
                            valeur: number;
                            /** @enum {string} */
                            unite: "seconds" | "minutes" | "hours" | "days";
                        } | {
                            /** @description A wall-clock date and time in the workspace time zone, YYYY-MM-DDTHH:MM, at most 30 days after the write (refused beyond: the engine wakes a contact after 30 days). Already past: nobody waits. */
                            date: string;
                        } | {
                            /**
                             * @description Until the next business hours of the workspace; no wait within them.
                             * @constant
                             */
                            heures_ouvrees: true;
                        };
                        /** @description The step played when the wait ends. */
                        suite?: {
                            [key: string]: unknown;
                        };
                    } | {
                        /** @description Sends the form within the 24-hour window and waits; the answers are saved as the form says. */
                        formulaire: {
                            /** @description A PUBLISHED WhatsApp form of the workspace (its Meta id, digits). */
                            formulaire_id: string;
                            /** @description The message text above the button. Absent: "Formulaire : <form name>". */
                            texte?: string;
                            /** @description The label of the button that opens the form. Absent: "Envoyer". */
                            bouton?: string;
                        };
                        /** @description The contact sent the form back. Absent: a sent-back form also takes autre_reponse. */
                        si_rempli?: {
                            [key: string]: unknown;
                        };
                        /** @description The contact writes instead. */
                        autre_reponse?: {
                            [key: string]: unknown;
                        };
                    } | {
                        /** @description Reads the JSON field and stores values in other fields. A missing path, or an empty or non-JSON source, EMPTIES the target field. */
                        extraire: {
                            /** @description A JSON field of the workspace, where an API call stores its answer. */
                            source: string;
                            lignes: {
                                /** @description Keys and ranks: order.status, items[0].name, items[-1] (the last); empty: the whole JSON. */
                                chemin: string;
                                /** @description The field that receives the value. */
                                champ: string;
                                /**
                                 * @description valeur (default): the value found; nombre: the number of items of the list found.
                                 * @enum {string}
                                 */
                                prendre?: "valeur" | "nombre";
                            }[];
                        };
                        /** @description The step played right after. */
                        suite?: {
                            [key: string]: unknown;
                        };
                    } | {
                        /** @description Sends the email and goes on without waiting; a failure is logged and never stops the journey. Needs the email feature of the plan. */
                        email: {
                            /**
                             * Format: uuid
                             * @description A mailbox of the workspace (its id).
                             */
                            boite: string;
                            /**
                             * Format: uuid
                             * @description An email template of the workspace (its id); its {{field}} variables take the contact's values.
                             */
                            modele: string;
                            /** @description Distinct recipients: the first in To, the others in Bcc. An address that resolves to nothing is skipped. */
                            destinataires: ({
                                /** @description A written email address. */
                                adresse: string;
                            } | {
                                /** @description A field of the contact holding an address, e.g. email; never name or wa_id. */
                                champ: string;
                            })[];
                        };
                        /** @description The step played right after. */
                        suite?: {
                            [key: string]: unknown;
                        };
                    } | {
                        /** @description Runs the call and goes on without waiting; a failure empties the field. The variables the call declares from the contact record leave with it. */
                        appel_api: {
                            /**
                             * Format: uuid
                             * @description A call declared in the workspace's API connectors (its id): its address, method, variables and body live there.
                             */
                            appel_id: string;
                            /** @description A field of the workspace where the answer is stored (a JSON field receives it whole). Absent: the call only sends. */
                            champ?: string;
                        };
                        /** @description The step played right after. */
                        suite?: {
                            [key: string]: unknown;
                        };
                    } | {
                        /** @description Transforms a value in a sandbox without network, in 200 ms at most; test_js_function tries it. */
                        fonction_js: {
                            /** @description The body of a function that receives the value read and returns the result (return is required). */
                            code: string;
                            /** @description The field read, or now for the date and time of the passage. */
                            source: string;
                            /** @description The field that receives the result; a failure empties it. */
                            champ: string;
                        };
                        /** @description The step played right after. */
                        suite?: {
                            [key: string]: unknown;
                        };
                    } | {
                        /** @description Groups of conditions tested top to bottom: the contact takes the FIRST true one, otherwise sinon. Plays at once, waits for nothing. */
                        condition: {
                            /** @description The name shown on its output. Absent: "Si réunie" for the first, "Famille N" otherwise. */
                            nom?: string;
                            /**
                             * @description all (default): every condition is true; any: at least one is. With no condition, all is always true and any never.
                             * @enum {string}
                             */
                            combiner?: "all" | "any";
                            clauses: ({
                                /** @description A field of the workspace, name, phone or bsuid, or a system field: systeme:dernier_message_recu, systeme:langue_detectee, systeme:pays, systeme:statut_conversation. */
                                champ: string;
                                /** @description By field type, as in the console: text contains, not_contains, eq, not_empty, empty; number eq, neq, lt, lte, gt, gte, not_empty, empty; yes/no is_true, is_false; JSON not_empty, empty, contains; date and systeme:dernier_message_recu after, before, older_than, newer_than, not_empty, empty; systeme:langue_detectee is, is_not, not_empty, empty; systeme:pays is_one_of; systeme:statut_conversation is, is_not (is: the conversation carries this status, among others). */
                                operateur: string;
                                /** @description The value compared as written (a number for a number comparison); for before and after, now or YYYY-MM-DDTHH:MM in the workspace time zone; for a language, its two-letter code; for the conversation status, one of a_traiter, en_attente, traitee, urgente, signalee, archivee. Absent for empty, not_empty, is_true, is_false. */
                                valeur?: string;
                                /** @description systeme:pays only: two-letter country codes (FR), from the contact's number. */
                                valeurs?: string[];
                                /** @description older_than and newer_than only: 3650 days at most. */
                                duree?: {
                                    valeur: number;
                                    /** @enum {string} */
                                    unite: "minutes" | "hours" | "days";
                                };
                            } | {
                                /**
                                 * @description A field of the latest conversation analysis.
                                 * @enum {string}
                                 */
                                analyse: "analyse_intention" | "analyse_sentiment" | "analyse_satisfaction" | "analyse_urgence" | "analyse_resolue" | "analyse_traitee_par" | "analyse_action" | "analyse_le";
                                /** @description As the field allows: analyse_intention: in, empty, not_empty (valeur: codes separated by commas among demande_devis, sav, reclamation, information, prise_rdv, achat, suivi_commande, retour, autre); analyse_sentiment: in, empty, not_empty (valeur: codes separated by commas among positif, neutre, negatif); analyse_satisfaction: gte, lte, empty, not_empty (valeur: a score from 0 to 10); analyse_urgence: gte, lte, empty, not_empty (valeur: a score from 0 to 10); analyse_resolue: is_true, is_false, empty, not_empty; analyse_traitee_par: in, empty, not_empty (valeur: codes separated by commas among humain, automatise, mba); analyse_action: in, empty, not_empty (valeur: codes separated by commas among creer_devis, rappeler, relancer, escalader, aucune); analyse_le: newer_than_days, empty, not_empty (valeur: 1 to 3650 days). */
                                operateur: string;
                                /** @description Absent for empty, not_empty, is_true and is_false. */
                                valeur?: string;
                            } | {
                                /** @description A tag, without surrounding spaces. */
                                etiquette: string;
                                /** @enum {string} */
                                operateur: "has" | "not_has";
                            } | {
                                /** @enum {string} */
                                jour: "is_weekday" | "is_weekend" | "is_one_of";
                                /** @description With is_one_of only: 0 (Sunday) to 6 (Saturday), distinct. */
                                jours?: number[];
                            } | {
                                /**
                                 * @description The business hours of the workspace.
                                 * @enum {string}
                                 */
                                heures_ouvrees: "within" | "outside";
                            } | {
                                /** @description HH:MM, in the workspace time zone. */
                                heure: string;
                                /** @enum {string} */
                                operateur: "before" | "after";
                            } | {
                                /** @enum {string} */
                                coordonnees: "has_phone" | "has_email" | "has_bsuid";
                            })[];
                            /** @description The step played when this group is the first true one. Absent: the scenario ends there. */
                            suite?: {
                                [key: string]: unknown;
                            };
                        }[];
                        /** @description No group is true. Absent: the scenario ends there. */
                        sinon?: {
                            [key: string]: unknown;
                        };
                    } | {
                        /** @description An RCS message (the "RCS message" block), sent through the RCS channel of the workspace (Enterprise plan). A carousel stays in the console. */
                        rcs: {
                            /** @description 3072 characters; 2000 with an image. A {{field}} is filled from the contact's record. */
                            texte: string;
                            /** @description The https address of a JPEG, PNG or GIF header image, which makes the message a card. */
                            image?: string;
                            /** @description Up to 11 buttons (4 with an image), in the order the contact sees them; two reply buttons never with the same text. */
                            boutons?: ({
                                /** @constant */
                                kind: "reply";
                                text: string;
                            } | {
                                /** @constant */
                                kind: "openUrl";
                                text: string;
                                /** Format: uri */
                                url: string;
                            } | {
                                /** @constant */
                                kind: "dial";
                                text: string;
                                phoneNumber: string;
                            } | {
                                /** @constant */
                                kind: "calendar";
                                text: string;
                                title: string;
                                description?: string;
                                startAt: string;
                                endAt: string;
                            } | {
                                /** @constant */
                                kind: "showLocation";
                                text: string;
                                latitude: number;
                                longitude: number;
                                label?: string;
                            } | {
                                /** @constant */
                                kind: "requestLocation";
                                text: string;
                            })[];
                        };
                        /** @description One per reply button, texte being its exact text; every reply button needs one (if need be { "humain": {} }). */
                        reponses?: {
                            texte: string;
                            /** @description Another step, of the same shape as entree: exactly one of template, message, agent, humain, vers_mba, question, action, attente, formulaire, extraire, email, appel_api, fonction_js, condition, rcs. */
                            suite: {
                                [key: string]: unknown;
                            };
                        }[];
                        /** @description RCS cannot reach the contact (a phone without RCS, a message not delivered): most often a WhatsApp template in its place. */
                        si_injoignable?: {
                            [key: string]: unknown;
                        };
                        /** @description Without reply buttons, the step once the message is delivered; with them, the step when the contact writes instead of tapping. */
                        suite?: {
                            [key: string]: unknown;
                        };
                    };
                    /** @description The fingerprint read by GET, if not sent in If-Match. */
                    empreinte?: string;
                };
            };
        };
        responses: {
            /** @description Success. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        /** @description The scn_ code, usable wherever a scenario is designated. */
                        code: string;
                        nom: string;
                        /**
                         * @description Only api scenarios can be replaced or deleted through the API.
                         * @enum {string}
                         */
                        origine: "console" | "api";
                        /** @description The nod_ code of the entry step: POST /v1/sends targets it for a scenario that opens with a message. */
                        entreeCode: string | null;
                        /** @description The recipe, read back from what is published. */
                        recette: {
                            nom: string;
                            entree: {
                                [key: string]: unknown;
                            };
                        };
                        /** @description Send it back in If-Match to replace the scenario. */
                        empreinte: string;
                        ouverture: ("whatsapp_template" | "whatsapp_session" | "rcs") | null;
                    };
                };
            };
            /** @description Error: invalid_body. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: plan_feature_unavailable. */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: template_not_found, scenario_not_found, client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: scenario_name_taken, scenario_managed_in_console, scenario_changed, scenario_not_describable. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: template_not_approved, unsendable_target, template_button_unknown, quick_reply_unwired, agent_unavailable, field_unknown, file_refused. */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: precondition_required. */
            428: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    deleteScenario: {
        parameters: {
            query?: never;
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path: {
                scenarioId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        /** @constant */
                        supprime: true;
                    };
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: plan_feature_unavailable. */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: scenario_not_found, client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: scenario_managed_in_console, scenario_in_use. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    listWebhooks: {
        parameters: {
            query?: never;
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            id: string;
                            url: string;
                            description: string;
                            types: string[];
                            active: boolean;
                            /** @description ISO 8601 date-time */
                            createdAt: string;
                            previousSecretValidUntil: string | null;
                            lastDeliveredAt: string | null;
                            retrying: number;
                            failed: number;
                        }[];
                        /** @description The plan’s maximum number of endpoints; null: unlimited. */
                        limit: number | null;
                        types: ("message.received" | "message.sent_from_phone" | "message.delivered" | "message.read" | "message.failed" | "link.clicked" | "contact.opted_out" | "conversation.analyzed" | "contact.risk_changed" | "template.status_changed" | "agent.action")[];
                        defaultTypes: ("message.received" | "message.sent_from_phone" | "message.delivered" | "message.read" | "message.failed" | "link.clicked" | "contact.opted_out" | "conversation.analyzed" | "contact.risk_changed" | "template.status_changed" | "agent.action")[];
                    };
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    createWebhook: {
        parameters: {
            query?: never;
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    url: string;
                    description?: string;
                    types?: ("message.received" | "message.sent_from_phone" | "message.delivered" | "message.read" | "message.failed" | "link.clicked" | "contact.opted_out" | "conversation.analyzed" | "contact.risk_changed" | "template.status_changed" | "agent.action")[];
                };
            };
        };
        responses: {
            /** @description Success. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        webhook: {
                            id: string;
                            url: string;
                            description: string;
                            types: string[];
                            active: boolean;
                            /** @description ISO 8601 date-time */
                            createdAt: string;
                            previousSecretValidUntil: string | null;
                            lastDeliveredAt: string | null;
                            retrying: number;
                            failed: number;
                        };
                        /** @description whsec_…, returned only here and at rotation. */
                        secret: string;
                    };
                };
            };
            /** @description Error: invalid_body. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: plan_limit_reached, plan_feature_unavailable. */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: webhooks_unavailable. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    getWebhook: {
        parameters: {
            query?: never;
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path: {
                webhookId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        url: string;
                        description: string;
                        types: string[];
                        active: boolean;
                        /** @description ISO 8601 date-time */
                        createdAt: string;
                        previousSecretValidUntil: string | null;
                        lastDeliveredAt: string | null;
                        retrying: number;
                        failed: number;
                    };
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: webhook_not_found, client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    deleteWebhook: {
        parameters: {
            query?: never;
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path: {
                webhookId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success, no content. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: webhook_not_found, client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    updateWebhook: {
        parameters: {
            query?: never;
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path: {
                webhookId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    description?: string;
                    types?: ("message.received" | "message.sent_from_phone" | "message.delivered" | "message.read" | "message.failed" | "link.clicked" | "contact.opted_out" | "conversation.analyzed" | "contact.risk_changed" | "template.status_changed" | "agent.action")[];
                    active?: boolean;
                };
            };
        };
        responses: {
            /** @description Success. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        url: string;
                        description: string;
                        types: string[];
                        active: boolean;
                        /** @description ISO 8601 date-time */
                        createdAt: string;
                        previousSecretValidUntil: string | null;
                        lastDeliveredAt: string | null;
                        retrying: number;
                        failed: number;
                    };
                };
            };
            /** @description Error: invalid_body. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: plan_limit_reached, plan_feature_unavailable. */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: webhook_not_found, client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    rotateWebhookSecret: {
        parameters: {
            query?: never;
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path: {
                webhookId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        secret: string;
                        /** @description ISO 8601 date-time */
                        previousSecretValidUntil: string;
                    };
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: webhook_not_found, client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: webhooks_unavailable. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    testWebhook: {
        parameters: {
            query?: never;
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path: {
                webhookId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        eventId: string;
                        delivered: boolean;
                        statusCode: number | null;
                        response: string;
                    };
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: webhook_not_found, client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: webhooks_unavailable. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    listWebhookDeliveries: {
        parameters: {
            query?: {
                before?: string;
                limit?: number;
            };
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path: {
                webhookId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            id: string;
                            eventId: string;
                            type: string;
                            /** @enum {string} */
                            status: "pending" | "delivered" | "failed";
                            attempts: number;
                            lastStatusCode: number | null;
                            lastResponse: string | null;
                            nextAttemptAt: string | null;
                            /** @description ISO 8601 date-time */
                            createdAt: string;
                            deliveredAt: string | null;
                            /** @description The exact body that was sent, byte for byte. */
                            body: string;
                        }[];
                        /** @description Pass it as before for the next page. */
                        nextBefore: string | null;
                    };
                };
            };
            /** @description Error: invalid_body. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: webhook_not_found, client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    replayWebhookDelivery: {
        parameters: {
            query?: never;
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path: {
                deliveryId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success. */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        replayed: true;
                    };
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: delivery_not_found, client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: delivery_not_replayable. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    replayWebhookFailures: {
        parameters: {
            query?: never;
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path: {
                webhookId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    since: string;
                };
            };
        };
        responses: {
            /** @description Success. */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @description How many deliveries were replayed. */
                        replayed: number;
                    };
                };
            };
            /** @description Error: invalid_body. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: webhook_not_found, client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    listRcsMessages: {
        parameters: {
            query?: never;
            header?: {
                /** @description For an agency key with the clients:manage scope: the client (GET /v1/clients) whose workspace the call runs in. */
                "X-Client-Id"?: string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        rcsMessages: {
                            name: string;
                            /** @enum {string} */
                            kind: "text" | "card" | "carousel";
                            variables: string[];
                        }[];
                    };
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: client_not_found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    listClients: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        clients: {
                            id: string;
                            name: string;
                            workspace_code: string;
                            /** @enum {string} */
                            plan: "free" | "solo" | "pro";
                            /** @constant */
                            on_free_until_top_up?: true;
                            keeps_until_month_end?: {
                                /** @enum {string} */
                                plan: "solo" | "pro";
                                until: string;
                            };
                            users: number;
                            whatsapp_number: {
                                number: string | null;
                                /** @enum {string} */
                                state: "connected" | "unlinked" | "cut_by_meta";
                            } | null;
                            ai: {
                                /** @enum {string} */
                                mode: "none" | "budget" | "unlimited";
                                cost_this_month_eur: number;
                                given_eur?: number;
                                left_eur?: number;
                            };
                            credit_line: {
                                /** @enum {string} */
                                state: "active" | "stopped";
                                until: string | null;
                                number_uses_it: boolean;
                                balance_eur: number;
                            } | null;
                        }[];
                    };
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked, agency_required. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    createClient: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    name: string;
                    /**
                     * @description none: no AI. budget: the AI stops once ai_budget_eur is used up. unlimited: only the agency’s credit, once empty, stops it.
                     * @default none
                     * @enum {string}
                     */
                    ai_mode?: "none" | "budget" | "unlimited";
                    /** @description Whole euros, with ai_mode budget only. */
                    ai_budget_eur?: number;
                };
            };
        };
        responses: {
            /** @description Success. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        name: string;
                        /** @constant */
                        plan: "free";
                    };
                };
            };
            /** @description Error: invalid_body. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: unauthorized. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: missing_scope, tenant_locked, agency_required. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: agency_suspended, client_limit_reached. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: rate_limited, quota_exceeded. Wait for Retry-After (seconds) before retrying. */
            429: {
                headers: {
                    /** @description Seconds to wait. */
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Error: internal_error. */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
}
