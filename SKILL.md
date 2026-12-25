---
name: ticktick
description: Manage the user's TickTick tasks, projects, tags and comments - list, search or filter tasks, create and update them, complete or move them, and read project columns. Use whenever the user asks about their to-do list, tasks, agenda, priorities, due dates, inbox or a TickTick project.
---

# TickTick

The `ticktick-connector` plugin exposes a TickTick account as MCP tools, so any
MCP client (Cindy, Claude, Codex, Cursor) can read and change it.

## When to use

- The user asks what is on their list, what is due, or what to do next.
- You need to add, change, complete or move a task.
- The user mentions TickTick, a project, a tag, a priority or a due date.

## Tools

**Projects**

| Tool | Use it for |
|---|---|
| `list_projects` | Every project plus the Inbox alias, with ids, names, colours and permissions. |
| `get_project` | One project, with its columns and open tasks (`includeTasks`, default true). |
| `create_project` / `update_project` | Create, rename, recolour or change the view or kind. |
| `delete_project` | Permanent. Requires `confirm: true` - ask the user first. |

**Tasks**

| Tool | Use it for |
|---|---|
| `list_tasks` | Tasks, optionally in one project or `"inbox"`; status open, completed or all. |
| `filter_tasks` | By project, date range, priority, tag or status - agendas and due-date queries. |
| `search_tasks` | Keyword search with optional project, tag, status and due-date filters. |
| `get_task` | One task with its checklist and recurrence. |
| `create_task` | New task; dates as `YYYY-MM-DD` or ISO 8601, priority none/low/medium/high. |
| `update_task` | Change fields; omitted fields stay as they are. |
| `complete_task` | One task, or up to 50 by id inside one project. |
| `move_tasks` | Move up to 50 tasks to another project. |
| `delete_task` | Permanent. Requires `confirm: true` - ask the user first. |

**Tags and comments**

| Tool | Use it for |
|---|---|
| `manage_tags` | List tags, or create one. |
| `rename_tag` | Creates the new tag, then removes the old one (TickTick has no rename API). Tasks do not move to the new tag. `deleted: false` means the old tag was kept. |
| `delete_tag` / `delete_all_tags` | Remove a tag everywhere, or every tag. Cannot be undone. TickTick may refuse; the tool then says so. |
| `manage_comments` | List, add or delete comments on a task. |

## Workflow

1. `list_projects` to get real project ids - never guess them.
2. `filter_tasks` or `list_tasks` to find the task, then `get_task` for details.
3. Change it with `update_task` / `complete_task` / `move_tasks`.

## Cautions

- `delete_task`, `delete_project`, `delete_tag` and `delete_all_tags` are
  permanent: confirm with the user first, then pass `confirm: true`.
- Prefer completing or moving over deleting.
- Ids come from a list call; do not invent them.
