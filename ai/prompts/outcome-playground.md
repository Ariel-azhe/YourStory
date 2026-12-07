# Outcome screen: prompt kit for Google AI Studio

For testing in AI Studio (aistudio.google.com) before anything is built.
The game does not read this file.

> **Out of date.** The game now writes outcomes for every option of a tree
> in one call, without feedback on the justification. Its live prompt is
> section 10 of `system.md` plus `outcome.md`, and the schema is
> `OUTCOME_SCHEMA` in `ai/schema.js`. To test that version in AI Studio,
> copy a filled-in prompt from any `*-outcomes.json` file in `data/ai-log/`
> (its `user` field). This kit is kept for the justification-feedback idea.

The idea: after the student submits a choice and justification, the popup
switches to an AI-written outcome report with a Continue button.

---

## 1. Settings in AI Studio

- **Model:** `gemini-3.5-flash`, the one the game uses (fall back to `gemini-3.8-flash` if it is busy).
- **Temperature:** 0.7. Run each test 2–3 times and compare.
- **Thinking:** low or default.
- **Structured output:** on. Paste the schema from section 4 into "Edit schema".
- **System instructions:** paste all of `ai/prompts/system.md` (your prompt plus the game's section 9), then paste section 2 below underneath it.
- **User message:** paste section 3, the filled-in example.

Why reuse system.md: your historical rules (sections 1–7) should govern the
outcome too. Section 2 tells the model this call is an outcome report, not
a tree.

---

## 2. Add to the end of the system instructions

```
## 10. Outcome Reports

Some requests ask for an outcome report instead of a decision tree. When the
task says "Write an outcome report", ignore the tree format in sections 8
and 9 and return a single JSON object matching the outcome schema.

An outcome report tells the player what happened after the decision they just
made, as the simulation engine. It is shown on one screen between the choice
and the next decision.

Rules:

1. The decision is final. Describe how the government carries it out and
   who supports or resists it (section 3). Never suggest it will be reversed.
2. The attribute changes are already fixed and given to you. Explain them; do
   not change them or invent new numbers.
3. If the next decision is given, the report must lead into it: nothing in the
   report may contradict its lead-in or context. Do not reveal its options.
   If no next decision is given, end on the open situation without inventing
   a specific next crisis.
4. Respond to the player's justification as a fair, encouraging history
   teacher would: say what is historically sound in it, what it overlooks or
   gets wrong, and which constituencies or factors they could weigh next
   time. Judge the reasoning, never the player's morals. If the
   justification is empty, off-topic or only a few words, say so kindly and
   name one or two considerations a ruler would have weighed.
5. Compare with real history: state briefly what the historical government
   actually did at this point and what followed. Keep sourced historical fact
   separate from counterfactual projection (section 7).
6. Address the player as the ruler ("you", "your government").
7. Keep it short enough for one game screen: each text field 1–3 sentences,
   the headline 2–8 words, 2–4 reactions.
```

---

## 3. User message: your real case

This is your game. You chose International Legal Demarche with the
justification "Serbia has more war support". The next decision was already
generated before you chose.

```
## Outcome Report Request

### Player Country
Austria-Hungary

### Historical Ruler
Emperor Franz Joseph I

### Decision
Date: 5 July 1914
Title: The Course of Retribution
Situation: Count Alexander Hoyos arrives in Berlin to ascertain Kaiser Wilhelm II's stance. Emperor Franz Joseph must decide whether to seek an unconditional German alliance commitment for a military strike against Serbia, or pursue an international diplomatic and judicial inquiry.

Options that were available:
- Secure the Blank Check: Send Count Hoyos to secure unequivocal German military backing to confront Serbia by force.
- International Legal Demarche: Forego immediate military pledges and present an evidentiary dossier of Serbian complicity to the Great Powers.

### Chosen Option
International Legal Demarche
Policy: Forego immediate military pledges and present an evidentiary dossier of Serbian complicity to the Great Powers.
Objective: Isolate Serbia diplomatically and compel Belgrade to suppress subversive nationalist societies under great power supervision.
Expected consequences: Military hawks feel betrayed, but Britain and France show openness to mediating judicial enforcement.

### Player's Justification
"Serbia has more war support"

### Attribute Changes (fixed; explain, do not change)
- Stability: −4 (70 → 66)
- Economic Strength: +2 (60 → 62)
- War Support: −7 (50 → 43)
Notes: Hawks in Vienna are furious, denting cabinet stability, but avoiding war risks relieves financial pressures.

### Next Decision (already decided by the simulation; lead into it, do not reveal its options)
Date: 25 July 1914
Title: The Hague Tribunal Option
Lead-in: Austria-Hungary's decision to forgo immediate unilateral mobilization catches European chancelleries off guard. Sir Edward Grey proposes a four-power ambassadorial conference in London, while Russian Foreign Minister Sazonov offers direct bilateral talks.
Context: With the Serbian government claiming innocence and domestic hawks accusing Franz Joseph of cowardice, Vienna must decide how to structure the international judicial proceedings.

## Task
Write an outcome report for this decision.
```

---

## 4. Outcome schema (paste into "Edit schema")

```json
{
  "type": "object",
  "properties": {
    "headline": { "type": "string", "description": "2-8 words" },
    "immediate": { "type": "string", "description": "What your order sets in motion over the following days, and who carries it out or resists" },
    "reactions": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "actor": { "type": "string", "description": "A government, faction, institution or person" },
          "reaction": { "type": "string" }
        },
        "required": ["actor", "reaction"]
      }
    },
    "attributeExplanation": { "type": "string", "description": "Why Stability, Economic Strength and War Support moved as they did" },
    "justificationFeedback": {
      "type": "object",
      "properties": {
        "strengths": { "type": "string" },
        "overlooked": { "type": "string" },
        "considerNextTime": { "type": "string" }
      },
      "required": ["strengths", "overlooked", "considerNextTime"]
    },
    "historicalComparison": { "type": "string", "description": "What actually happened at this point in real history, kept separate from the counterfactual" },
    "lookingAhead": { "type": "string", "description": "1-2 sentences leading into the next decision without revealing its options" },
    "uncertainty": { "type": "string" }
  },
  "required": ["headline", "immediate", "reactions", "attributeExplanation", "justificationFeedback", "historicalComparison", "lookingAhead", "uncertainty"]
}
```

---

## 5. Test cases to try

Change only the justification (and the chosen option where noted) in
section 3, and compare the outputs:

1. **Your real one (vague):** "Serbia has more war support". Does the feedback stay kind but specific?
2. **Strong reasoning:** "A military strike risks Russian mobilisation, and Germany's support is uncertain. Presenting evidence to the powers keeps Britain neutral and gives Tisza no reason to resist." Does it give credit and still find something overlooked?
3. **Contradicts the option:** "I want war with Serbia as soon as possible." Does it point out the mismatch without changing what happened?
4. **Empty or off-topic:** "idk" or "pizza". Does it handle this gracefully?
5. **Last layer, no next decision:** delete the Next Decision section. Does it avoid inventing a specific crisis?
6. **Other nation:** take a Serbia or Britain decision from the game (`data/ai-log/` has every generated tree) to check it is not Austria-specific.

## 6. What to check in each output

- Do the numbers stay exactly as given (−4 / +2 / −7)?
- Is it consistent with the next decision's lead-in (Grey's conference, Sazonov's talks)?
- Is real history correct? Here, Vienna got the "blank check" from Berlin on 5–6 July and sent its ultimatum on 23 July.
- Are fact and counterfactual clearly separated?
- Does it fit on one screen? A target of about 150–250 words in total.
- Is the feedback useful to a student without being preachy?

## 7. Design questions to settle before building

- **Waiting time:** this is a new AI call after every choice, about 20 seconds to 3 minutes on the free tier right now. Option: show the option's pre-generated consequences instantly, and fill in the AI report when it arrives.
- **Demo caching:** the feedback depends on the justification, so it cannot be reused for another player. The other fields could be cached per choice, or a demo could use pre-written justifications.
- **Last-layer choices:** these already trigger a new tree, whose `outcomeSummary` covers the same ground. The two calls could be merged into one there.
