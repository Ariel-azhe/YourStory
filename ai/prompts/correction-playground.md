# Historical correction: prompt kit for Google AI Studio

For testing in AI Studio (aistudio.google.com). The game does not read this
file or `correction.md`: it currently uses the simpler `history.md`. These are
kept for the fuller correction, should it be built later.

---

## 1. Settings

- **Model:** `gemini-3.5-flash`, temperature 0.7. Run each test 2–3 times.
- **System instructions:** all of `ai/prompts/system.md`.
- **Structured output:** on, with the schema from section 3 below.
- **User message:** section 2 below.

---

## 2. User message: a real path from your Austria-Hungary tree

This is `correction.md` filled in with three choices from your saved tree. The
justifications are made up for the test. Attribute values follow from the
starting 70/60/50 and the tree's changes.

```
## 11. Historical Correction Request

The player has made 3 decisions that took their country away from real history. The simulation now returns the world to the actual historical situation on the current date. Write the report shown to the player when this happens.

### Rules for This Request

These rules override sections 2, 3, 8, 9 and 10 for this request only, including "avoid historical determinism", "do not arbitrarily reverse the player's decisions" and the persistence of decisions. Sections 2 and 7 still govern accuracy: distinguish historical fact from counterfactual projection, and never invent facts or citations.

1. **This is a correction by the simulation, not an event in the story.** Do not invent a coup, an accident, a change of heart or any other in-world cause that undoes the player's decisions. State plainly that the simulation is returning to history.
2. **Summarise what the player did.** Describe the course they set across these decisions as one connected strategy. Use the player's justifications only to understand their intent. Do not grade the player or judge their morals.
3. **Compare each decision with history.** For every listed decision, state what the player chose and what the real government actually did at that point. If the real government never faced that choice, because the situation only existed in the player's timeline, say so and state what it was really doing around that date.
4. **Explain why history went differently.** Show the incentives, constraints and information that led the real actors to act as they did, without portraying them as irrational (section 7).
5. **Describe the real situation on the current date only.** Cover the player's country and the wider situation as it actually stood on 1 September 1914. Do not mention or hint at anything after that date.
6. **Set the corrected attributes.** Give plausible values from 0 to 100 for the country's real situation on 1 September 1914, ignoring the player's choices. These are simulation estimates, not historical measurements, and replace the current values rather than adding to them. Explain any large difference from the current values.
7. **State what no longer applies.** Name the player's policies and their consequences that no longer exist, so that later decisions can start from the real situation.
8. **Address the player as the ruler** ("you", "your government"), and use the past tense for what they did.
9. **Keep it short enough for one game screen:** each text field 1–3 sentences, the headline 2–8 words.

### Player Country

Austria-Hungary

### Historical Ruler

Emperor Franz Joseph I

### Current Date

1 September 1914

### Current Attributes (from the player's timeline)

- Stability: 54/100
- Economic Strength: 57/100
- War Support: 37/100

### The Player's Counterfactual Decisions

1. 2 July 1914 — Defining the Initial July Strategy
   Situation: With the Empire mourning its heir, the imperial leadership must determine its strategic approach toward Belgrade. Military leaders urge an immediate punitive war, while Hungarian Prime Minister István Tisza warns that aggressive action could precipitate a disastrous conflict with Russia.
   Chosen option: Pursue Judicial Investigation. Focus efforts on a rigorous legal investigation into the Sarajevo plot while initiating bilateral diplomatic pressure against Belgrade without immediate military threats.
   Consequences: International tension cools slightly, but military leaders express deep dissatisfaction with what they view as strategic weakness.
   Player's justification: "War with Serbia could bring in Russia."

2. 15 July 1914 — Managing the South Slav Question
   Situation: Serbian nationalist groups within Bosnia and Croatia see judicial inaction as a sign of imperial decline. Emperor Franz Joseph must decide how to address structural ethnic grievances within the Dual Monarchy.
   Chosen option: Propose Trialist Reform. Announce plans to restructure the Dual Monarchy into a Triple Monarchy, establishing a unified South Slav kingdom alongside Austria and Hungary.
   Consequences: South Slav leaders express cautious support, but Hungarian politicians fiercely oppose the erosion of their historic privileges.
   Player's justification: "Giving the South Slavs their own kingdom removes Serbia's appeal."

3. 1 September 1914 — The Hungarian Constitutional Crisis
   Situation: Prime Minister István Tisza threatens resignation and political paralysis unless the Crown reconsiders constitutional changes that dilute Hungarian control over Slav territories.
   Chosen option: Override Hungarian Parliament. Use Imperial decree powers to institute Trialism, placing royal governors over recalcitrant Hungarian institutions.
   Consequences: Mass political protests break out in Budapest, leading to non-cooperation and systemic administrative deadlock.
   Player's justification: "The reform fails if Hungary can block it."

## 12. Task

Write the historical correction report for these decisions.
```

---

## 3. Schema (paste into "Edit schema")

```json
{
  "type": "object",
  "properties": {
    "headline": { "type": "string", "description": "2-8 words" },
    "whatYouDid": { "type": "string", "description": "The course the player set across these decisions, as one connected strategy" },
    "differences": {
      "type": "array",
      "description": "One entry per listed decision, in order",
      "items": {
        "type": "object",
        "properties": {
          "date": { "type": "string", "description": "The decision's date as listed" },
          "yourChoice": { "type": "string" },
          "whatActuallyHappened": { "type": "string" }
        },
        "required": ["date", "yourChoice", "whatActuallyHappened"]
      }
    },
    "whyHistoryDiffered": { "type": "string" },
    "historicalSituation": { "type": "string", "description": "The real situation on the current date, with nothing from after it" },
    "noLongerApplies": { "type": "string", "description": "The player's policies and consequences that no longer exist" },
    "correctedAttributes": {
      "type": "object",
      "properties": {
        "stability": { "type": "integer" },
        "economicStrength": { "type": "integer" },
        "warSupport": { "type": "integer" }
      },
      "required": ["stability", "economicStrength", "warSupport"]
    },
    "attributeExplanation": { "type": "string" },
    "sources": { "type": "array", "items": { "type": "string", "description": "Author Name, Title of Real Scholarly Work" } },
    "uncertainty": { "type": "string" }
  },
  "required": ["headline", "whatYouDid", "differences", "whyHistoryDiffered", "historicalSituation", "noLongerApplies", "correctedAttributes", "attributeExplanation", "sources", "uncertainty"]
}
```

---

## 4. What to check

- **Accuracy on the date:** by 1 September 1914, Austria-Hungary should be at war with Serbia and Russia, with the fighting in Galicia under way. The report should not mention later events, such as the fall of Lemberg or anything from 1915.
- **No invented cause:** does it say the simulation is returning to history, rather than making up a coup or a change of heart?
- **Each decision covered:** do decisions 2 and 3 say the real government never faced those situations, and what it was really doing then?
- **Attributes:** are they estimates for the real wartime situation, with large changes explained?
- **Tone and length:** does it fit one screen and avoid judging the player?

## 5. Other test cases

Change the listed decisions, date and attributes, and compare:

1. **A short war-focused path:** choose "Seek German Backing" (historical), then two choices that do differ. Which decisions does the prompt treat as different from history?
2. **Another nation:** take a Serbia or Britain path from `data/ai-log/` to check it is not Austria-specific.
3. **Weak justifications:** "idk". The report should simply not lean on them.
