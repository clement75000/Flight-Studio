# 0009: Claude offers choices at every step, and the user makes them

A film is made by two: Claude brings ideas, the user decides and brings their own. So no step ends in one answer to take
or leave, and none waits for an empty box to be filled in.

| Step              | What Claude offers                                    | What the user can do instead                   |
| ----------------- | ----------------------------------------------------- | ---------------------------------------------- |
| Before the flight | Three shot plans                                      | Say what the flight is about, or fly with none |
| In the air        | Up to three shots, by the rules on this PC (ADR 0005) | Ask for others, or let Auto play               |
| After landing     | Three films this flight could become                  | Add a touch, write their own, ask for others   |
| In the cut        | Three things to do next                               | Write a note, or edit by hand                  |
| After a note      | Two or three ways to do it, each a set of changes     | Keep only some changes, or none                |
| Publishing        | Three angles for the title and the thumbnail          | Add a touch, write their own, ask for others   |

- **Offered without asking.** When footage is ready, after a first cut and after a render, the server asks for the next
  ideas itself (`offers.ts`), so they are there when the user arrives. It does not when Settings say so, when Claude Code
  is missing or signed out, when the month is past the amount to warn at, or when the user has asked for something else.
- **An idea is only words** (`studio/ideas.json`). Choosing one sends it, with the user's own words, to the button that was
  there before. Claude needs no tool for it, but for footage without flight data, where it may look at the contact sheets.
- **Never in the way.** The user's own idea works while Claude is still looking, and asking for something ends the search.
- **A proposal holds ways, each with its changes.** One from before this is read as a single way.
- **Auto is not asked anything**: it exists for a pilot whose hands are full.
