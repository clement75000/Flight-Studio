# 0010: What runs by itself after landing

The promise is "land, and a first cut is waiting". So when a recording has ended, the studio prepares the footage, Claude
makes the first cut, and a critic looks at it and proposes changes. The user chooses how far that goes (`landing`: nothing,
the cut, or the cut and the critic), on Record and under Settings. Before the cut, Claude finds the charts of the flight,
unless Settings says not to ([0018](0018-charts.md)). When that fails, the cut is made without them.

This spends the user's plan without a click, so it has limits:

- **Nothing is paid for twice.** What is left to do is in `studio/flight.json`, so it goes on after a restart. A step is taken
  off that list before Claude is asked: a crash or a failure loses the step, and the user can ask for it by hand.
- **It never replaces work.** A flight that has a cut gets no other: another take is only prepared. A critic only proposes.
- **Only for a flight recorded here that ended normally.** Never for a test, a recording that broke off, or opened footage.
- **It holds back, and says why**, when Claude Code is missing or signed out, or when the month's amount is passed. That
  amount still blocks nothing the user asks for.
- **It stops when the user stops it.** Stopping a step, or doing it by hand, forgets the rest.

Each step is an ordinary job with an ordinary conversation ([0007](0007-conversations.md)): one at a time, none while
recording, with a Stop key.

What the user writes on Record about the film goes to the shot plan and to the first cut, so that both serve one idea.
