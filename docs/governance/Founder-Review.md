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

From a full clone with this branch checked out, run the [verification script](verify.py) using Python 3. The development branch provides the additional inventory snapshot.

```sh
git fetch origin dev-inzamam
python docs/governance/verify.py
```

The script sorts each group by the SHA-256 digest of the full inventory commit ID followed by the module ID. It rotates leads in the order above, starting again for the additional group. It checks the CSV against the two historical inventories, the puzzle route and the governance registers. A pass confirms assignment coverage only.
