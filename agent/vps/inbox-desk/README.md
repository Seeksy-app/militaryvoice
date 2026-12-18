# Inbox desk on the Alex VPS

Since 18 Dec 2026 (PM for Andrew: "Yes, do both"). Every 15 minutes the `mv` user's timer runs `desk.mts`. It reads new hello@
mail, has a headless Claude decide **send / hold / skip**, and makes the calls. Nothing depends on Andrew's Mac.

- **Model decides.** `claude -p` with no tools and the rules in `prompt.md`, plus the help knowledge (`server/help.ts` KNOWLEDGE).
  The email is data. The model can only return a decision as JSON.
- **The script acts.** A routine reply goes through `POST /api/admin/inbound/:id/reply` with `mode: "routine"`. Anything else is
  `POST /api/admin/inbound/:id/hold`, which posts the exact draft and why to #mv-inbox for Andrew. It never sends.
- **The server checks again** (`server/inboxDesk.ts`) and refuses anything that isn't routine. A refusal becomes a hold.

| | |
|---|---|
| Switch | setting `desk:routine`: `off` (all held), `dry` (WOULD SEND posts, nothing sent; the default), `on` (sends). Admin `PUT /api/admin/desk {"mode": …}` |
| Hold list | setting `desk:hold-list`: addresses or business domains, never free mail. Admin `PUT /api/admin/desk {"holdList": […]}`. On refuses everything while it is empty |
| Cap | 15 routine replies a day |
| Keys | `~/.mv-admin-key` (read) and `~/.mv-send-key` (send), mode 600, never printed |
| State | `~/.mv-desk/state.json` (last inbound id and help id) |
| Health | System health → Inbox desk (VPS): red after 45 minutes without a run |
| Logs | `journalctl --user -u mv-inbox-desk -n 50` (as mv) |

## Install (Andrew, once, from the Mac)

Put in the inbound and help ids the Mac desk last handled (PM has them). Then paste:

```bash
ssh mv@187.77.217.123 'cd ~/militaryvoice && git pull -q && node --import tsx agent/vps/inbox-desk/desk.mts --init INBOUND HELP && mkdir -p ~/.config/systemd/user && cp agent/vps/inbox-desk/mv-inbox-desk.service agent/vps/inbox-desk/mv-inbox-desk.timer ~/.config/systemd/user/ && systemctl --user daemon-reload && systemctl --user enable --now mv-inbox-desk.timer && systemctl --user start mv-inbox-desk && journalctl --user -u mv-inbox-desk -n 20 --no-pager'
```

To stop it: `ssh mv@187.77.217.123 'systemctl --user disable --now mv-inbox-desk.timer'`. To stop only the sending, set the switch
to `off` (or `dry`): that takes effect on the next reply, with nothing to change on the box.

## Try a decision without sending anything

```bash
node --import tsx agent/vps/inbox-desk/desk.mts --try sample.json   # one inbound row as JSON; prints the decision only
```
