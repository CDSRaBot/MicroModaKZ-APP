# Quickstart Validation: Telegram Mini App Shopping UI

This guide covers local development and UI validation. Fixture-based checks do
not require a Telegram Serverless token and do not prove live Bot API,
`query_id`, or hosting behavior.

## Prerequisites

- Node.js 24 and npm.
- Project dependencies restored from the lockfile.
- No bot token or other secret is needed for local fixture mode.

## Local checks

After implementation, run:

```powershell
npm test
npm run typecheck
npm run build
```

Expected results:

- unit tests cover endpoint mapping, localized error normalization, state
  transitions, and stable submission ID retries;
- TypeScript checking passes;
- Vite writes a deployable static site to `dist/`.

To inspect the production build locally:

```powershell
npm run preview
```

Use the browser at the printed local URL. Browser preview must use an injected
fixture client or show the safe “open in Telegram” state; it must not pass a
fake user ID to production endpoints.

## Local scenarios

1. Browse a populated and empty catalog; inspect a product with and without
   images; verify a broken image placeholder. At phone, intermediate, and
   desktop widths, confirm two, three, and four columns with a 3:4 image frame.
   Confirm images beyond two viewport heights are not requested until they
   approach the visible area.
2. Open product detail and verify the two-line title, image gallery,
   description/product facts, and localized Telegram MainButton. Add a product
   and verify the app offers “Continue browsing” or “Open cart” without
   submitting an order.
3. Add a product, open the cart, increase and decrease its quantity, remove
   the line, and use “Continue shopping” from both empty and populated carts.
   Verify the UI renders the returned cart total and preserves the last
   confirmed state after a failed mutation.
4. Use a fixture cart line absent from the published catalog; verify it is
   marked unavailable and can be removed.
5. From a populated cart, continue to checkout; verify the phone number,
   explicit phone-consent, pickup/delivery selection, delivery-only address,
   optional comment, and server-returned review/confirmation. Verify invalid
   phone, missing consent, and missing delivery address errors preserve the
   entered values.
6. Simulate an uncertain order response; retry and verify the same
   `submission_id` is sent, while only that ID (not phone/address/comment) is
   kept in session storage. After reload, re-enter the form and verify the
   recovery path uses the same ID.
7. Start the fixture UI with `npm run dev:demo` and add `?flow=inquiry` to
    the local URL. From a populated cart, verify checkout mode is fetched before
    rendering, order fields are absent, the relay/privacy disclosure is shown,
    and inquiry submission displays the returned inquiry ID and explicit
    publication/admin-notification outcomes. Verify inquiry retries reuse a
    separate submission ID and never call the order endpoint. Remove the query
    parameter to return to the standard order fixture.
8. Repeat localization tests for `kk`, `ru`, and `en`, and verify unsupported
    locale falls back to `ru`.
9. Verify an inquiry-mode endpoint error for an existing active inquiry
    directs the customer to continue or close the bot conversation. The local
    fixture and endpoint contract tests verify idempotency, privacy disclosure,
    and separate order/inquiry submission keys; they do not prove Telegram
    delivery behavior.
10. Retry an inquiry with the same submission ID and verify no duplicate.
    Simulate query-result, admin-notification, and relay failures independently;
    verify saved inquiries remain available, partial/unknown results are
    explicit, and unsafe one-shot results are not blindly retried.
11. Verify the one-active-thread rule, route customer messages to active
    administrators, route an admin reply-to-notification only from the active
    administrator who received that notification, and close from both customer
    and administrator controls. Confirm relay delivery is deduplicated by
    source chat/message, each copy is tagged with the inquiry ID, unsupported
    group/service messages are not relayed, confirmed rate-limit/forbidden
    relay failures can be retried by an active administrator, unknown outcomes
    are not retried, and message bodies are absent from persistent delivery
    records and logs. A new inquiry must be accepted only after closure.
12. Change light/dark theme fixtures and viewport width; verify readable
    colors, reachable primary actions, and no horizontal overflow.
13. Verify Telegram BackButton and MainButton behavior with a host bridge
    fixture. This does not replace testing inside Telegram.

## Telegram runtime validation

When test-bot and Serverless access are available:

1. Build the static frontend and verify `tgcloud.jsonc` points at `dist`.
2. Deploy using the project deploy script, which must build before `tgcloud push`.
   Set `CATALOG_NAME` in `tgcloud/lib/miniapp-config.js` to the store/catalog
   name shown to customers. Copy the printed `https://app<app_id>.tgcloud.ai/`
   address into `MINI_APP_URL` in the same file, then deploy again. Until this
   public URL is configured, `/start` reports that the shop is unavailable and
   does not send an invalid launch button.
3. In the bot's private chat, use `/inquiry` as an active administrator to
   inspect and change the persistent inquiry-mode setting. Confirm an inactive
   or unknown Telegram user cannot open the controls or change the setting.
   The panel exposes retries only for definite rate-limit/forbidden notification
   failures; uncertain send outcomes must not be retried.
4. Open `/start` in a private bot chat and launch the Mini App with the inline
   `web_app` button. Verify the endpoint receives verified user context and a
   usable `query_id` without the frontend supplying either value.
   A channel post can instead use a regular URL button to a BotFather-configured
   Mini App direct link such as `https://t.me/<bot_username>/<short_name>`.
   That launch is not the private-chat `web_app` flow and does not provide the
   originating-chat `query_id` required by `answerWebAppQuery`.
5. Submit an inquiry and verify `answerWebAppQuery` publishes the result in
   that originating chat, and active admins receive a notice with reply/close
   controls. Verify the app may close and the bot chat provides the success and
   close controls. Check that the inquiry is a separate record and not an
   order.
6. Exchange customer and administrator messages in both directions. Verify
   the inquiry ID is included, non-admin users cannot reply/close as admins,
   non-owner users cannot close the customer's inquiry, and message bodies
   are absent from application logs/storage.
7. Close as customer, then submit a new inquiry; repeat with admin close.
   Verify only one active inquiry can exist per customer.
8. Exercise disabled mode, empty/unavailable cart, missing `query_id`,
   notification rate limits, forbidden admin chats, and uncertain delivery.
   Verify the inquiry remains retrievable, a bot-authored fallback is never
   presented as a customer post, the UI never claims an unconfirmed chat post,
   and the admin retry path does not duplicate the inquiry.
9. Confirm standard pickup/delivery order behavior, localization, theme
   changes, Telegram BackButton/MainButton behavior, and that no raw init data
   or client-supplied identity is trusted.

Do not consider local fixture success evidence for platform authentication,
SDK endpoint execution, Bot API behavior, `query_id`, deployment, or schema
migration. Production release is blocked until the inline launch and
`answerWebAppQuery` path have passed on the actual Serverless runtime.

## Demo image attribution

The catalog prototype uses these public Flickr photographs under Creative
Commons Attribution 2.0 (CC BY 2.0):

- [“Cambreia's Fashion Dress”](https://www.flickr.com/photos/27452603@N06/4116971279)
  by Graffiti Photographic, [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/).
- [“Cambreia's Fashion Dress”](https://www.flickr.com/photos/27452603@N06/4116987551)
  by Graffiti Photographic, [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/).

The photographs are displayed in a fixed 3:4 frame and may be visually cropped
by CSS `object-fit: cover`; the source image files are not modified. Replace
these examples with approved product photography before launch.
