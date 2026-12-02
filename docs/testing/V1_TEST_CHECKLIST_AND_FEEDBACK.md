# TRACCI V1 Public Beta — Test Checklist & Feedback Form

Instructions for testers: Run through each test case in order on your device, record whether it passed or failed, note any bugs or screenshots, and submit the filled checklist alongside the feedback form at the bottom.

**Tester Info**
- **Name / Handle:** `________________`
- **Date:** `________________`
- **Device Model & Android Version:** `________________`
- **App Version:** `1.0.0 (V1 Public Beta)`
- **Tested Theme Mode(s):** `[ ] Dark  [ ] Light  [ ] System`

---

## 1. Beta Test Matrix

| Test ID | Feature | Steps | Expected Result | Actual Result | Pass / Fail | Tester Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `T-01` | APK Installation | Download the signed beta APK, enable unknown app install if prompted, install, and open TRACCI. | App installs cleanly without crash or missing permissions and opens on the Guest Mode Welcome screen with local storage notice. | | | |
| `T-02` | Guest Entry & Persistence | Tap **Continue as Guest**, load or create a goal, then force-close and reopen TRACCI. | App enters workspace immediately with zero login prompts and restores Guest workspace directly on restart. | | | |
| `T-03` | Quick Guide & Local Notice | Open **More → Settings**, review Guest Storage warning, open **Open Quick Guide**, and check **Privacy & Terms**. | Quick Guide 3-card walkthrough, local data warning, and legal screen all open cleanly and return to tabs without data loss. | | | |
| `T-04` | Multi-Goal Isolation | Create **Main Goal A** and **Main Goal B** from Goals tab using both starter modes. | Both Main Goals stay simultaneously active; switching between them shows independent trees & progress. | | | |
| `T-05` | Milestones & Tasks Authoring | Open a Goal Tree, tap `+ Add Node`, add a Milestone and multiple Tasks (including one Optional task). | New nodes render inside the horizontal tree with zero overlapping cards and readable titles. | | | |
| `T-06` | Dependencies & Auto-Unlock | Add Task 1 as a prerequisite for Task 2. Try creating a circular dependency (`Task 1 -> Task 2 -> Task 1`). Then complete Task 1. | Circular link is blocked with a clear error. Task 2 shows `Locked` while Task 1 is open, and unlocks automatically to `Available` when Task 1 completes. | | | |
| `T-07` | Focus Mode, Search & Minimap | Open Search & Filter bar, type a task keyword, pick a status filter, toggle Focus Mode (or long-press a node), and tap nodes on the Minimap. | Non-matching/out-of-branch items dim cleanly, Search selects target nodes, and Minimap tracks camera viewport accurately. | | | |
| `T-08` | Approval & Rejection Flow | Set a task to require approval, move `Start -> Submit`, open Inbox / Node Inspector, `Reject` with a reason, then revise and `Approve -> Complete`. | Rejecting without a reason is blocked; saved rejection reason and history remain visible; approving + completing reaches 100% progress cleanly. | | | |
| `T-09` | Safe Node & Goal Deletion | Open a Milestone with children → tap Delete → review impact warning → test Cancel, Detach/Cascade, and deleting a spare Main Goal. | Impact warning lists dependents/blockers clearly; deleting does not leave orphan broken state or wrong progress math. | | | |
| `T-10` | Light, Dark & System Themes | Visit **More → Settings**, toggle Light → Dark → System, inspect Today, Goals, Goal Tree, Inbox, and modals, then force-close & reopen app. | All screens/modals/badges maintain strong readable contrast; chosen theme persists after app restart. | | | |
| `T-11` | Airplane Mode & Offline Execution | Turn on Airplane Mode, create/edit/complete a task, force-close & reopen TRACCI cleanly. | Guest storage banner clearly explains data is local; edits stay fast and survive restart with zero network errors. | | | |
| `T-12` | Local Goal Deletion & Clean Slate | Delete a spare test goal inside the Goals tab, then optionally tap **View Welcome Notice** in Settings and tap **Continue as Guest**. | Deleted goal is cleanly removed; remaining goals stay intact across Welcome screen navigation. | | | |

---

## 2. Quick Product Feedback Template

1. **Overall first impression (1–5):** `___ / 5`
2. **Which flow felt fastest or most intuitive?**
   > `____________________________________________________________________`
3. **Where did you feel confused, stuck, or unsure what to tap next?**
   > `____________________________________________________________________`
4. **Did any screen look crowded, clipped, or hard to read in Light or Dark mode?**
   > `____________________________________________________________________`
5. **Top 1 improvement or bug fix you want before V1.1:**
   > `____________________________________________________________________`

---

## 3. Bug Report Snippet (Copy & Fill Per Issue)

```text
Summary: 
Test ID (if any): 
Theme Mode (Light / Dark / System): 
Steps to Reproduce:
1. 
2. 
3. 
Expected Behavior: 
Actual Behavior: 
Screenshot / Screen Recording Attached: Yes / No
```
