# Positions and candidates are embedded in the voting session

A voting session's positions, and each position's candidates, are arrays inside the one `VotingSession` document, each with its own `_id`. The first sketch had three collections. With them, creating, editing or deleting a ballot touches three collections and needs a transaction, and reading one takes three queries. A ballot is small and bounded (at most 50 positions, 50 candidates per position and 500 candidates per session, well under MongoDB's 16 MB document limit), it is always read and written as a whole, and it freezes when voting opens. A single-document write is atomic, so the whole ballot changes or none of it does, with no transaction.

## Consequences

- Ballots (Phase 3) refer to `positionId` and `candidateId`, the subdocument `_id`s. Those ids must stay stable, so a replace of the positions keeps every `_id` the client sends back.
- Checking that a candidate belongs to a position is one read of the session.
- Results (Phase 4) aggregate ballots by `candidateId` and take names from the session document.
- Raising the limits far beyond these numbers would mean revisiting this decision.
