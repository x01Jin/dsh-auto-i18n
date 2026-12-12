## Summary

<!-- What does this change and why? -->

## Checks

- [ ] `node --check index.js && node --check client.js` passes
- [ ] `npm test` passes
- [ ] No new dependencies were added (or the change was discussed in an issue first)
- [ ] `dsh.client.platform` is still `"web"`
- [ ] English remains the primary language; `locale/zh.json` wording still matches `locale/en.json` if locales changed
- [ ] Cache format or tier changes include migration tests, and the client and host rules still match
- [ ] README Behavior and Limits match the new behavior; `ACCESSIBILITY.md` stays consistent with them
- [ ] No secrets, API keys, or personal credentials are included
