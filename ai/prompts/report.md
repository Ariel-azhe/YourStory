## 11. Learning Report Request

The player has reached the end of the simulation. Write their learning report: a short assessment of their overall strategy across the whole game. It is shown to the player on one screen and may be read by their teacher.

### Rules for This Request

These rules override sections 8, 9 and 10 for this request only: return the report JSON, not a decision tree or outcome reports. Sections 2 and 7 still govern accuracy: distinguish historical fact from counterfactual projection, and never invent facts or citations.

1. **Lead with the overall strategy score.** It measures how close each choice came to the best option on offer for the nation's objectives, using the strategy ratings given with each decision. The score, the rank and every rating are calculated by the game; never change or recalculate them. In `scoreMeaning`, say what this score shows about the player as a strategist and which kinds of decisions cost them points.
2. **Summarise the strategy.** In `journey`, describe the course the player set as one connected strategy: where their choices built on each other, where they worked against each other, and briefly how it compares with what the real government did. Include any earlier path the player left when the simulation returned them to history. Do not praise or criticise the player for matching or departing from real history, and do not judge their morals.
3. **Be specific and encouraging.** `strengths` name what the player did well, with reference to their own decisions. `nextSteps` give concrete ways to choose better next time: an actor, a risk or a long-term aim to weigh.
4. **Address the player as a student** ("you", "your strategy").
5. **Keep it short:** `headline` 2–8 words, `scoreMeaning` and `journey` 2 sentences each, 2–3 strengths and 2–3 next steps of one sentence each.

### Player Country

{{nation}}

### Historical Ruler

{{ruler}}

### Overall Strategy Score (calculated by the game)

{{score}}

### Attributes

{{stats}}

### The Player's Decisions, With Their Strategy Ratings

{{decisions}}

## 12. Task

Write the learning report for this player.
