# Constructed and mode chooser journeys

The browser inventory for issue [426](https://github.com/sjarmak/mtg-lab/issues/426) covers the Constructed editor and Play mode chooser. It records reachable control families and meaningful states, with a replay through editing, saving, reopening and starting a game. It does not establish exhaustive coverage of every sequence or native Safari behavior.

Owner and evidence: [Constructed journeys thread](https://ampcode.com/threads/T-01a24d2a-cf57-7388-a0c1-51dc2a74dbb0). Draft and Sealed execution belong to the Limited owner; the played table belongs to the Play owner.

## Replay uses the actual application shell

`packages/ui/test/deck/constructed-journey.browser.test.ts` mounts `LabApp` through `live-constructed-journey-entry.ts`. The neutral committed Tideglass Reach cards and two data-URL bundles make source selection, set facets and saved state reproducible without a running lab. Three 60-card starter decks share twelve spell identities, three copies each, and 24 basics. The second bundle has no preconstructed decks.

The four viewport cases are 390×844, 844×390, 1024×768 and 1440×900. The first three use coarse-pointer and touch emulation; desktop uses mouse input. Native selects are exercised by keyboard. Each case starts with a fresh browser profile and removes it afterward. Card illustrations are deliberately absent from this hermetic replay, so geometry does not depend on a machine's asset cache.

Ordinary presses scroll the control into view, check clipping ancestors and nine inset hit points, and dispatch actual touch or mouse input. Touch controls must expose at least 43px of height, allowing a pixel of measurement tolerance around the 44px design floor. Fixed inspector panels escape ancestor clipping. Tall cards, sample-card buttons and textareas use their visible scrollport intersection, which lets a person inspect a full-size card in a short landscape pane without pretending the whole card fits there.

Run on an orb:

```sh
MTG_REQUIRE_BROWSER=1 npx vitest run --project browser packages/ui/test/deck/constructed-journey.browser.test.ts
```

Candidate `31b14bbcc7`, tree `6be1e217c2bb1d29a403460933562db444e7ec96`, passed all four viewport journeys on the warm 16-CPU orb. The command exited 0 in 86 seconds. Changed-TypeScript lint and formatting also exited 0. This focused result is not full landing clearance; types, complete related closure and scanners run separately on the reconciled candidate.

## Mode chooser inventory

The full staged app was opened at `#/play/constructed` and navigated through Draft, Sealed, Commander and Momir. The raw `ui:probe` snapshots retain each route, control inventory, viewport, source selection and image-decode state. A probe's synthetic click prepares an appearance state; the coordinate replay supplies the interaction assertions.

| Control family | Reachable states | Replay coverage |
| --- | --- | --- |
| Constructed, Draft, Sealed, Commander, Momir links | Current-page marker and each hash route | All five links at all four sizes |
| Playing with search | Selected source, open suggestions, no match, cleared search | No-match search and Clear format search |
| Playing with native picker | Multiple sources, selected source changes | Switch to the bundle without decks, verify explanatory state, switch back |
| Against a bot / Over this network | Selected bot; network unavailable without a server | Bot chooser observed; network dealing is outside this isolated environment |
| Your deck / Opponent deck selectors | Distinct matchup and mirror-capable options | Choose different decks and verify both values after Swap decks |
| Bot policy selector | Strong and Greedy | Select Greedy |
| Deck tile Use this deck / vs Opponent | Selected player and opponent badges | Both tile actions and both native selectors |
| Inspect deck link | Opens the named deck for browsing | Inventoried in staged app; separate deck-gallery journey not included |
| Play against bot | Enabled complete matchup or disabled incomplete deck | Complete chooser matchup reaches Roll for first; builder Play does too |
| Printed Commander and Momir controls | Backend-readiness error and unavailable start when gateway is absent | Navigation and rendered unavailable state only; no Forge match claimed |

The real staged source picker includes printed formats and unavailable rows. The neutral replay exercises the source-selection mechanism with two custom bundles; it does not certify every printed format, every source option or a live two-seat LAN table.

## Constructed inventory

The editor is reached at `#/customize/decks?open=build`. Phone portrait presents Your deck and Playable cards switches. Wider screens show both panes; the inspector becomes a separate desktop column or a touch-device sheet. Filters, per-pane Display and Tools reveal secondary controls without replacing the build.

| Control family | Reachable states | Replay coverage |
| --- | --- | --- |
| Five land Add / Cut pairs | Suggested initial base, manually adjusted base, zero disables Cut | Each color changes exactly its own count by +1, then restores the initial counts |
| Suggest a mana base | Disabled while suggested, enabled after a manual adjustment | Adjust a Forest, suggest again, verify all five original counts |
| Starter deck buttons | Empty spell list, populated 60-card deck | Reef patrol populates 60 cards |
| Your deck / Playable cards | One visible pane on portrait, split panes elsewhere | Both switches where present |
| Filters / Close filters | Closed button, open scrollable filter panel | Both directions on touch layouts |
| Search the playable cards | Whole pool, no match, matching card | No match, Show every card reset, exact card search |
| White, Blue, Black, Red, Green, Colorless facets | Independent pressed/unpressed toggles and combined matching | Each toggles on and off |
| Set-code facets | Multiple staged sets, union of selected facets | Select both TGR and REF, then narrow back to TGR |
| Pool card face | Unselected, selected, inspectable | Coordinate press on the searched card |
| Card-copy Add / Cut | Zero, up to four copies, capped Add, removable card | Inspector adds the fourth copy, verifies disabled Add, removes it |
| Inspect / Close inspector | Collapsed touch inspector, open sheet, desktop inspector | Open and close on touch; inspect same selected card on desktop |
| Display summaries | Closed, open per-pane controls | Open and close both panes |
| Compact list / Full cards | Pool strips or full faces | Both pool views |
| Decklist / Full cards | Deck text rows or full faces | Both deck views |
| Group by | Color, card type, rarity and mana value | All four options in both panes |
| Expand pane / Restore split view | Desktop expanded pane and normal split | Expand and restore each pane on desktop |
| Pane divider | Mouse drag, keyboard resize and stored split | Desktop ArrowRight changes the announced share; Home restores it. Pointer drag remains outside the replay |
| Sample hand | Closed, seven-card hand, short-deck refusal | Open, verify seven cards, close |
| On the play / On the draw | Seventh-card hand with or without first draw | Both, including first-draw visibility |
| Mulligan / bottom-card choice | Owes one bottom, selected card, new hand clears state | Mulligan, select a bottom card, New hand |
| Hand seed | Editable deterministic sample seed | Change to another seed and back; verify the original hand returns |
| Tools / Close tools | Inline desktop tools or touch popover | Both where present |
| Undo / Redo | No history, changed build and restored build | Both; also undo Clear |
| Saved decks summary | Closed, unsaved, editing saved deck | Open and close |
| Deck name / Save as a new deck | Blank disables save, named new deck, duplicate name refusal | Save initial name, refuse duplicate name, fork under another name |
| Save changes | No open deck disables update, existing deck can be renamed | Rename and verify page title |
| Saved row Open / Delete / Export | Open original, delete fork, request file | All three; deletion only affects the disposable profile |
| Import / Export | Closed, visible selectable decklist text | Open and close |
| Deck as text / Load this list | Valid list, unknown-card refusal, imported unsaved build | Invalid import, reset to displayed deck, valid import |
| Show the deck on screen | Appears after text edit; restores current build text | Verify exact restored text |
| Save this to a file | Browser asked for download; text remains available | Verify request notice, not file-delivery success |
| Open a deck file | Native OS file picker, read failure, valid file | Inventoried; OS picker not replayed |
| Clear the deck | Disabled with no selected spells, enabled populated deck | Clear and undo |
| All decks / saved library tile | Library view, open named saved deck | Leave editor, reopen saved tile, reload document, verify name and 60-card count |
| Play this deck | Incomplete-build refusal, valid complete deck | Valid saved deck reaches Roll for first; table play is owned separately |

This inventory groups repeated controls by the action they perform. It does not count every card's copy of Add, Cut or Inspect as a separate tested action, nor does it claim every filter combination or decklist error has been tried.

## The replay found small controls, clipping and a lost saved-deck ID

The initial test-only candidate `2cf5d8b966` failed at the basic-land buttons on all three touch sizes because they were 24px tall. Desktop reached the end and exposed an incorrect test expectation: an empty Constructed build starts with a suggested 24-card mana base, so an Add/Cut round trip returns to that initial base. Disposable diagnostic runs with and without a preceding mouse movement showed identical +1/−1 transitions for all five colors.

Candidate `91c6951700` passed the land-control steps, then found the Sample hand disclosure at 26.8px on portrait phone and iPad-sized views. The repairs give Constructed land/copy steppers and summaries a 44px floor, arrange land groups responsively, and give Sample hand an inline-flex 44px coarse-pointer target. Desktop control sizing stays unchanged.

The landscape card failure was a test assumption: a full-size face is taller than its scroll pane, but the visible face can be tapped and the inspector shows the complete card. The fixed-inspector Close failure likewise came from clipping its ancestors in the helper, even though fixed positioning escapes those ancestors. Both corrections preserve actual hit ownership checks.

Later runs found the portrait Tools panel extended 90px below the workspace that clips it, leaving import buttons partly inaccessible. Tools now anchors between the toolbar and the workspace bottom. Constructed panes reserve space for scrollbar tracks that covered the right edges of land controls and Sample hand. The nine-point check samples inside rounded corners rather than outside a tile's painted shape, and native source selection waits for the asynchronous picker to return after a change.

The saved-library tile opened a new unnamed build because it discarded the saved deck's ID. It now passes that ID into the editor and records the saved-deck route, so reloading can reopen the named saved deck. The journey asserts the name and 60-card count after both tile selection and reload.

Portrait's later saved-tile hit failure came from nearest scrolling placing its center behind fixed bottom navigation. Diagnostic measurements showed another 45px of document scroll available, matching the navigation height. Centering targets before measuring cleared the tile without changing page padding or relaxing hit ownership checks. All four viewport journeys then completed.

The [shared interface-copy rule](../handoff/ui-screenshots.md#interface-copy) removes explanations already conveyed by controls. This batch removes the save/import paragraphs and duplicate matchup classification, shortens storage/download warnings, and reduces shared spell/creature shortfalls to counts. Actual refusal messages remain.

## Appearance evidence uses staged art separately

Candidate probes read the Limited owner's staged public directory without modifying it or restarting a lab. XMP is selected in the Constructed pool to keep the final visible frame inside a manifest with available illustrations. Pool and inspector frames passed `--require-art` with loaded illustrations, local mana artwork, no visible pending art and no failed visible image decodes.

Inspected viewports include desktop, phone portrait, phone landscape and 1024×768 tablet. Inspector frames show readable rules and the Close/Add/Remove row; Remove is disabled when the selected card has zero copies. A scrollable pool may show only part of a full-size card, especially on landscape phones. The coordinate replay checks selecting that visible card area and operating its inspector.

The mode chooser deliberately displays deck summaries rather than card faces, so its captures have zero card illustrations. Its local mana symbols decode successfully. Applying `--require-art` to that summary-only screen refuses it as designed; the builder pool and inspector supply the loaded-art evidence instead.

An `/api/health` or `/engine-api/readiness` proxy refusal in these candidate probes means no remote game server was attached. It supplies no evidence about a running lab's server health. Remaining acceptance includes native Safari/WKWebView, physical iPhone/iPad interaction, browser/OS file dialogs, live network creation/join, and the inventoried controls explicitly marked outside the replay above.
