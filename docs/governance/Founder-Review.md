# Dinsii Studio | Founder review assignments

**Assignment coverage GREEN (29/29)** | **Publication rights AMBER (on hold)**

Our three-person founding team includes two co-founders and the founder who heads marketing. Leads coordinate evidence gathering. Only actual contributors can attest to their own work. No signatures or authorship inferred.

24 games at 62a515d comprise 20 directories and four dedicated pages. Five additional games at f56ec14 bring the register to 29. Mindfulness is a companion player. Jigsaw Puzzle and zigsa-puzzle are the same game, confirmed by cognitive-data.js line 80.

## Raihan - CTO and Co-founder

Baseline (8) - Tower Blocks, Pattern Rep, Schulte Table, Memorise Emoji, Tic Tac Toe, Spot the Difference, Sliding Puzzle, Number sequence recall

Additional (2) - Tetris, Memorize pictures

## Inzamam - Founding Engineer and Co-founder

Baseline (8) - Trivia quiz, Addition, Alphabet pair matching, Adaptive Training, Memory sequence, Coloured words, Arrow Swipe, 2048

Additional (2) - Cube Challenge, Find the New Emoji

## Founder and Head of Marketing

Baseline (8) - Find matching emoji, Pair of cards, Nonogram, Tower of Hanoi, Whack-a-Mole, Chess, I went to the market, Sudoku

Additional (1) - Jigsaw Puzzle

## Outstanding checks

Collect signed file-level declarations and upstream URLs, commits and licences. Check five sound cues, three panels, font build histories, local replacements and Tetris branding separately. Keep 51 original portraits excluded. Record both commercial and redistribution evidence before individual signoff.

## Independent check

Open the [assignment register](Assignments.csv) for module IDs and individual review leads. The [ownership register](GAME_OWNERSHIP_REGISTER.md) and [asset register](GAME_ASSET_REGISTER.csv) track the separate rights review.

Run these commands in the governance directory of the ZIP or checkout using Python 3.9 or later.

```sh
python verify.py
python -O verify.py
```

Offline checks use the pinned registers and [five route entries](Additional-routes.txt) extracted from cognitive-data.js at the historical inventory snapshot. They do not access game media or fetch history. The historical ID is only a fixed sorting seed. For each group, sort by SHA-256 of the seed plus module ID and rotate leads in the order above.

Keep the extracted directory structure intact, including THIRD_PARTY_NOTICES.md at the root. The verifier checks all eight documents and its own file against SHA256SUMS. It treats CRLF as LF for package text only. For an independent integrity check compare SHA256SUMS with the copy in the trusted GitHub commit.

In a checkout of the governance branch with main commit 62a515d available, run `python docs/governance/verify.py --git` from the repository root. This also checks the manifest against HEAD, all 24 baseline games and every tracked runtime file under student-app/frontend/src/features/games at that baseline. Only .gitattributes and .gitkeep are excluded. Raw Git bytes are hashed without line-ending conversion. LFS pointer IDs are compared without downloading media. Historical-only and local-preview records are covered by document integrity checks, not a fresh retrieval of those snapshots.

A pass confirms the recorded inventory, document integrity and assignments. It does not grant publication rights.
