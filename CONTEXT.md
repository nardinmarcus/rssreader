# Namoo Reader

Namoo Reader is a personal RSS reading and creation workspace. This file is the project glossary: shared names for product concepts, not implementation notes.

## Workspace Views

**Workspace View**:
One of Namoo Reader's mutually exclusive main content views: ordinary reading, curated periodicals, personal space, or a contributor profile. Source selection, article asset tabs, and periodical cadence are choices within a Workspace View, not separate Workspace Views.
_Avoid_: modal, source, browser tab

## Information Sources

**Built-in Source**:
A publication deliberately curated as part of Namoo Reader's shared source catalog, with a stable identity across deployments. An administrator may still enable or disable it for the current workspace.
_Avoid_: bundled feed, default subscription, hard-coded source

**Custom Source**:
A publication subscribed by an administrator for the current workspace without making it part of Namoo Reader's shared curation.
_Avoid_: built-in source, temporary feed

**Mixed List**:
The chronological reading list across enabled sources, either for all categories or one category. Undated ordinary feed entries take their place by first arrival, but undated WeChat and Xiaoyuzhou imports do not count as newly published.
_Avoid_: source history

**Unread Scope**:
The first 100 entries (or fewer if the list is shorter) in a sidebar tab's **Mixed List**, before subtracting the reader's read entries.
_Avoid_: all unread entries, time window

## Curated Periodicals

**Daily Input Snapshot**:
The source choices, eligible article candidates, evidence, and earlier frozen daily history used for a particular daily edition build. It describes the build inputs rather than the selected events or published edition; the candidate cutoff and scoring time remain distinct.
_Avoid_: published revision, selected events, live source catalog

**Published Revision**:
A built revision of a periodical issue whose content and content hash are fixed once published. Later workflow states, including finalizing and frozen, advance state without rewriting the published revision.
_Avoid_: editable issue, live draft

## Progressive Web App

**Installable Shell**:
The minimal set of static client assets and web app metadata that lets a user add Namoo Reader to the home screen and open it as a standalone window.
_Avoid_: native app, packaged app, offline app

**Offline Shell**:
The Installable Shell when it can still paint the application chrome without a network. It does not include article lists, bodies, sessions, or AI outputs.
_Avoid_: offline mode, offline reading, full offline app

**Online Content Contract**:
The rule that all reading, personal workspace, moderation, and AI work require a live network. When offline, the Offline shell may open, but content surfaces must refuse to pretend data is available.
_Avoid_: stale feed, offline cache of entries, cached API responses

**Shell Update Prompt**:
An explicit user confirmation before a new Installable Shell replaces the one currently controlling the page.
_Avoid_: silent force refresh, automatic skipWaiting without consent

## Annotations

**Highlight Annotation**:
A reader's private note anchored to a selected passage of the original or the translation. Only its author can see it; it never appears in public assets, feeds, or contributor pages. 划线.
_Avoid_: comment on article, margin note without anchor

**Annotation Margin Rail**:
The absolutely positioned overlay beside article content that shows Highlight Annotation cards aligned with their passages. It renders only when the agent panel is open or the view is immersive and the reader pane is wide enough; when the agent panel is collapsed the rail never renders and the content column centers in the widened reader instead.
_Avoid_: sidebar, comment panel, right panel

## Agent Access

**Public Read API**:
The versioned, read-only contract under `/api/v1`, shared by the remote MCP endpoint and the Agent Skill. It never reads the browser session; fields stay stable while the browser's private `/api/*` changes freely.
_Avoid_: internal API, `/api/entries` as public API

**Personal API Token**:
A read-only `nmr_…` credential a signed-in reader creates for their own agents. It unlocks original full text and the reader's own stars, history, highlights and AI assets on the Public Read API and MCP only; it never signs into the website and carries no admin rights.
_Avoid_: API key (that name belongs to AI providers), session token
