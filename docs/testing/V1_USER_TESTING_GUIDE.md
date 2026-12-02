# TRACCI V1 Public Beta — User Testing Guide

Welcome to the TRACCI V1 Public Beta! Thank you for helping test TRACCI before public launch. You do **not** need any technical background to follow this guide — just walk through the steps below on your Android phone and let us know what feels smooth, confusing, or broken.

---

## 1. Installing the Android Beta APK

1. Download the `.apk` file from the beta release link shared with you by the TRACCI team (`[DOWNLOAD LINK PROVIDED AT RELEASE]`).
2. Tap the downloaded `.apk` file in your browser downloads or your phone's **Files** app.
3. If Android asks *"For your security, your phone is not allowed to install unknown apps from this source"*:
   - Tap **Settings**, turn on **Allow from this source**, and tap **Back**.
4. Tap **Install**, wait a few seconds, and tap **Open** to launch **TRACCI**.

> **Note:** Beta builds save your goals locally on your device in Guest Mode. Avoid clearing app storage or uninstalling TRACCI during testing if you want to keep your test workspace.

---

## 2. Entering Guest Mode (Primary V1 Entry)

TRACCI V1 launches directly in **Guest Mode** with no account or internet connection required:

1. On the **Welcome** screen, read the local storage notice.
2. Tap **Continue as Guest** to enter TRACCI immediately.
3. Anytime you close and reopen TRACCI, it restores your Guest workspace directly without asking you to log in again.
4. *(Cloud sign-up, login, email verification, and password recovery are deferred to the next release.)*

---

## 3. Data Persistence & Quick Guide Onboarding

- **Local Storage Warning:** Your goals, milestones, tasks, and theme choice are stored **only on this device**. Clearing TRACCI app data or uninstalling the app permanently removes them.
- **Quick Guide:** You can revisit the 3-card product walkthrough anytime via **More → Settings → Open Quick Guide**.
- **Privacy & Welcome Notice:** You can review the Welcome local notice via **More → Settings → View Welcome Notice** without erasing your goals.

---

## 4. Creating Your First Main Goal

TRACCI supports multiple independent goals at the same time — finishing one never holds up another.

1. During onboarding (or anytime from the **Goals** tab), tap **+ New Main Goal**.
2. Type a clear **Goal Title** (for example: *"Launch Personal Portfolio"* or *"Complete 5K Training Plan"*).
3. Choose how you want to start:
   - **Template Starter:** Creates an example Milestone + Task skeleton you can customize right away.
   - **Minimal Starter:** Creates a single milestone and starter task cleanly.
4. Tap **Create Goal** to open its interactive Goal Tree.

---

## 5. Creating Milestones & Tasks

Inside any Goal Tree:

- **Add a Task or Milestone:** Tap **+ Add Node** in the top header (or select an existing node on the tree to open its details panel and tap **+ Add Task** / **+ Add Milestone** inside that branch).
- **Required vs. Optional:** Mark core work as **Required** so it counts toward goal progress, or toggle **Optional** for bonus tasks that won't block completion.
- **Priorities & Deadlines:** Optionally choose a priority (`Low`, `Medium`, `High`, `Critical`) and target date (`YYYY-MM-DD`).
- **Editing / Safe Deletion:** Select any node to edit its title/notes, or tap **Delete Node** to preview affected child items before choosing **Detach** or **Delete Branch**.

---

## 6. Adding Dependencies & Seeing How Unlocking Works

Dependencies ensure steps happen in the right order without cluttering your active list.

1. Tap a Task or Milestone you want to unlock **later** (for example, *"Publish Website"*).
2. In its details panel, scroll to **Prerequisites** and tap **Add Prerequisite**.
3. Pick the step that must finish first (for example, *"Write Case Studies"*).
4. **What changes automatically:**
   - The later step becomes **Locked** (padlock color) with a curved dependency line showing what is blocking it.
   - Only ready work shows as **Available**.
   - Once you complete every prerequisite, TRACCI automatically changes the waiting step from **Locked** to **Available** so you can start it!
   - *(TRACCI automatically prevents impossible loops such as A waiting on B while B waits on A.)*

---

## 7. Submitting Work & Approving / Rejecting

1. Select an **Available** task and tap **Start** to move it to **In Progress**.
2. Tap **Submit** when the step is ready for review.
3. Open the **Inbox** (Review Queue) tab — or stay inside the node inspector — to review submitted steps:
   - Tap **Approve** / **Complete** if the work meets your standard.
   - Or tap **Reject** and enter a brief explanation (e.g., *"Need mobile layout check first"*). TRACCI saves that rejection history on the task and lets you revise and resubmit.

---

## 8. Tracking Progress

- **No Manual Percentages:** Progress bars and percentages update automatically from the bottom up based strictly on completed **Required** steps. Optional tasks never inflate or block completion.
- Check live goal completion in three places:
  - **Today tab:** Shows tasks ready or active right now.
  - **Goals tab:** Shows each Main Goal card and percentage bar.
  - **More → Analytics:** Shows task breakdowns across statuses and overall completion.

---

## 9. Switching Themes (Light, Dark & System)

1. Go to **More → Settings**.
2. Under **Appearance**, pick **Light**, **Dark**, or **System** (follows your Android phone setting).
3. Close and reopen the app — your selected theme stays saved and looks crisp across every tab and the Goal Tree canvas.

---

## 10. Testing Offline Reliability & Force-Close Persistence

TRACCI V1 Guest Mode works 100% locally without requiring mobile data or Wi-Fi.

1. Turn on **Airplane Mode** (or disable Wi-Fi & mobile data).
2. Create a new task, edit a title, set a prerequisite, and complete an available step inside TRACCI.
3. Force-close TRACCI from Android's app switcher, then reopen it.
4. Confirm your goals, node statuses, and selected theme load back identically in Guest Mode without data loss. *(Cross-device cloud sync is scheduled for the next release.)*

---

## 11. Reporting Bugs

If you encounter a freeze, visual overlap, error banner, or unexpected behavior:

1. Check **More → Help & Feedback** for quick tips and beta app version info.
2. Note your phone model, Android version, theme mode (`Light` or `Dark`), a screenshot, and record the bug in the **Test Checklist & Feedback Form** (`docs/testing/V1_TEST_CHECKLIST_AND_FEEDBACK.md`) or our repository issues page.

---

## 12. Sharing Product Feedback

We also want to hear what feels awkward, slow, or missing! Use the **Quick Product Feedback Template** inside `docs/testing/V1_TEST_CHECKLIST_AND_FEEDBACK.md` to tell us:
- Which part felt fastest and most helpful?
- Where did you hesitate or get confused?
- What would make TRACCI part of your daily routine?
