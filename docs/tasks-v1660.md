# Bike Packing Production v1660

## Scope

Hidden Tasks view for the designated private work layout. The existing account
and layout API still control ownership. The UI selector and local preference
only change presentation. The gesture cannot grant access to data.

Three presses on the title open the prompt. Only an explicit request sends
mail. The existing Auth service verifies the manual sign-in code. Confirmation
uses an isolated request without credentials so the response cannot replace
the browser login. A matching account and live session are required again.
The mode and display preferences are local to the account in this browser.
Repeat the gesture and confirm to leave. No changes to Auth, MCP or imports.

The board reuses placement and packed marks. Dropping on another card in Tasks
places it alongside the target. An independent publication selector records a
value only. The work layout blocks bulk unpack. The checkmark survives a move
and later changes during a pending save remain queued. Ordinary trips keep
native behavior.

## Verification and release

- Run npm run check, npm run test:critical, node --test tests/critical/task-mode.test.js,
  npm run build and npm run check:live-api-contract.
- Run node scripts/test-task-mode.mjs with Chrome and Edge installed. Network
  requests are intercepted. The work fixture replaces the selector only in
  memory. The negative fixture uses the unmodified bundle. Check cancellation,
  rejection, manual confirmation, toggles, search, completion, filtering,
  movement, overlapping saves, reload and exit. This does not send mail or
  exercise a real account.
- Compare public v1659 hashes, review the PR against the Production branch,
  and verify the merged tree matches the tested commit. Use the guarded FTPS
  incremental manifest for app.js, styles.css, index.html, release-contract.json
  and sw.js only. Preserve the matching rollback. Verify public hashes again.
  Keep deployment evidence under ignored ftp-upload/v1660-tasks. Follow the
  standing 0-confirmed/2-unconfirmed retention rules and protect active rollback.
- The owner completes the first real email challenge in the signed-in work
  browser. No real mail or Trello data is part of the automated acceptance.
