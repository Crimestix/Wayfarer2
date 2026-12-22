// Erzeugt von scripts/srd/fruehere-staende.mjs – nicht von Hand ändern.
//
// Frühere ausgelieferte Stände von SRD-Regelbausteinen (nur Wahlen und Wirkungen, in SRD-Kennungen wie im Datenstand).
// Schlüssel: Kennung des Eintrags, bei Merkmalen einer Spezies mit „#<slug>“. Steht ein Baustein genau so in einer
// Kampagne, hat ihn niemand bearbeitet: „Regelbausteine nachtragen“ ergänzt ihn (srdRules.ts, planRuleBackfill).

export interface SupersededRule {
  effects: unknown[];
  choices: unknown[];
}

export const SRD_SUPERSEDED: Readonly<Record<string, readonly SupersededRule[]>> = {
 "srd-5.2.1:classes:barbarian/ability-score-improvement": [
  {
   "effects": [],
   "choices": [
    {
     "id": "feat",
     "label": "Talent",
     "count": 1,
     "from": {
      "from": "pages",
      "variant": "feat",
      "featCategory": "general"
     }
    }
   ]
  }
 ],
 "srd-5.2.1:classes:barbarian/brutal-strike": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:barbarian/danger-sense": [
  {
   "effects": [
    {
     "t": "saveNote",
     "abilities": [
      "dex"
     ],
     "text": "Vorteil, solange du nicht kampfunfähig bist"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:barbarian/epic-boon": [
  {
   "effects": [],
   "choices": [
    {
     "id": "feat",
     "label": "Epische Gabe",
     "count": 1,
     "from": {
      "from": "pages",
      "variant": "feat",
      "featCategory": "epic-boon"
     }
    }
   ]
  }
 ],
 "srd-5.2.1:classes:barbarian/fast-movement": [
  {
   "effects": [
    {
     "t": "speed",
     "mode": "walk",
     "meters": 3,
     "op": "add"
    },
    {
     "t": "note",
     "text": "Gilt nicht in schwerer Rüstung."
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:barbarian/feral-instinct": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:barbarian/indomitable-might": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:barbarian/path-of-the-berserker/frenzy": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "columnValue",
     "column": "rage-damage",
     "label": "Zusatzschaden",
     "die": 6
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:barbarian/path-of-the-berserker/intimidating-presence": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "intimidating-presence",
     "label": "Einschüchternde Präsenz",
     "count": 1,
     "rest": "long"
    },
    {
     "t": "action",
     "activation": "bonus",
     "uses": "intimidating-presence"
    },
    {
     "t": "note",
     "text": "Auch neu nutzbar gegen eine Nutzung Kampfrausch."
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "intimidating-presence",
     "label": "Einschüchternde Präsenz",
     "count": 1,
     "rest": "long"
    },
    {
     "t": "action",
     "activation": "bonus",
     "uses": "intimidating-presence"
    },
    {
     "t": "note",
     "text": "Auch neu nutzbar gegen eine Nutzung Kampfrausch."
    },
    {
     "t": "saveDc",
     "ability": "str",
     "save": "wis"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:barbarian/path-of-the-berserker/mindless-rage": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:barbarian/path-of-the-berserker/retaliation": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:barbarian/persistent-rage": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:barbarian/primal-knowledge": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:barbarian/rage": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "rage",
     "label": "Kampfrausch",
     "count": {
      "column": "rages"
     },
     "rest": "long",
     "shortRegain": 1
    },
    {
     "t": "action",
     "activation": "bonus",
     "uses": "rage"
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "rage",
     "label": "Kampfrausch",
     "count": {
      "column": "rages"
     },
     "rest": "long",
     "shortRegain": 1
    },
    {
     "t": "action",
     "activation": "bonus",
     "uses": "rage"
    },
    {
     "t": "columnValue",
     "column": "rage-damage",
     "label": "Schadensbonus"
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "rage",
     "label": "Kampfrausch",
     "count": {
      "column": "rages"
     },
     "rest": "long",
     "shortRegain": 1
    },
    {
     "t": "action",
     "activation": "bonus",
     "uses": "rage"
    },
    {
     "t": "columnValue",
     "column": "rage-damage",
     "label": "Schadensbonus"
    },
    {
     "t": "extraDamage",
     "on": "strength",
     "column": "rage-damage",
     "note": "im Kampfrausch"
    },
    {
     "t": "note",
     "text": "Im Kampfrausch: resistent gegen Hieb-, Stich- und Wuchtschaden, Vorteil bei Stärke-Würfen und -Rettungswürfen, keine Zauber."
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:barbarian/reckless-attack": [
  {
   "effects": [
    {
     "t": "action",
     "activation": "other"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:barbarian/relentless-rage": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:bard/ability-score-improvement": [
  {
   "effects": [],
   "choices": [
    {
     "id": "feat",
     "label": "Talent",
     "count": 1,
     "from": {
      "from": "pages",
      "variant": "feat",
      "featCategory": "general"
     }
    }
   ]
  }
 ],
 "srd-5.2.1:classes:bard/bardic-inspiration": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "bardic-inspiration",
     "label": "Bardische Inspiration",
     "count": {
      "ability": "cha"
     },
     "rest": "long"
    },
    {
     "t": "action",
     "activation": "bonus",
     "uses": "bardic-inspiration"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:bard/college-of-lore/cutting-words": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "action",
     "activation": "reaction",
     "uses": "bardic-inspiration"
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "action",
     "activation": "reaction",
     "uses": "bardic-inspiration"
    },
    {
     "t": "columnValue",
     "column": "bardic-die",
     "label": "Inspirationswürfel"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:bard/college-of-lore/magical-discoveries": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:bard/college-of-lore/peerless-skill": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:bard/countercharm": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:bard/epic-boon": [
  {
   "effects": [],
   "choices": [
    {
     "id": "feat",
     "label": "Epische Gabe",
     "count": 1,
     "from": {
      "from": "pages",
      "variant": "feat",
      "featCategory": "epic-boon"
     }
    }
   ]
  }
 ],
 "srd-5.2.1:classes:bard/font-of-inspiration": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "bardic-inspiration",
     "label": "Bardische Inspiration",
     "count": {
      "ability": "cha"
     },
     "rest": "short"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:bard/jack-of-all-trades": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:bard/spellcasting": [
  {
   "effects": [],
   "choices": [
    {
     "id": "cantrips",
     "label": "Zaubertricks",
     "count": {
      "column": "cantrips"
     },
     "from": {
      "from": "spells",
      "minLevel": 0,
      "maxLevel": 0,
      "mode": "known"
     }
    },
    {
     "id": "prepared",
     "label": "Vorbereitete Zauber",
     "count": {
      "column": "prepared"
     },
     "from": {
      "from": "spells",
      "minLevel": 1,
      "maxLevel": 9,
      "mode": "prepared"
     }
    }
   ]
  }
 ],
 "srd-5.2.1:classes:bard/superior-inspiration": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "columnValue",
     "column": "bardic-die",
     "label": "Inspirationswürfel"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:bard/words-of-creation": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:cleric/ability-score-improvement": [
  {
   "effects": [],
   "choices": [
    {
     "id": "feat",
     "label": "Talent",
     "count": 1,
     "from": {
      "from": "pages",
      "variant": "feat",
      "featCategory": "general"
     }
    }
   ]
  }
 ],
 "srd-5.2.1:classes:cleric/blessed-strikes": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [],
   "choices": [
    {
     "id": "blessed-strikes",
     "label": "Gesegnete Schläge",
     "count": 1,
     "from": {
      "from": "list",
      "options": [
       {
        "id": "divine-strike",
        "label": "Göttlicher Schlag",
        "effects": [
         {
          "t": "note",
          "text": "Einmal je Zug +1W8 gleißend oder nekrotisch bei einem Waffentreffer (ab Stufe 14: 2W8)."
         }
        ]
       },
       {
        "id": "potent-spellcasting",
        "label": "Verstärkte Zaubertricks",
        "effects": [
         {
          "t": "note",
          "text": "Weisheitsmodifikator auf den Schaden von Klerikerzaubertricks."
         }
        ]
       }
      ]
     }
    }
   ]
  }
 ],
 "srd-5.2.1:classes:cleric/channel-divinity": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "channel-divinity",
     "label": "Göttliche Macht fokussieren",
     "count": {
      "column": "channel-divinity"
     },
     "rest": "long",
     "shortRegain": 1
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "channel-divinity",
     "label": "Göttliche Macht fokussieren",
     "count": {
      "column": "channel-divinity"
     },
     "rest": "long",
     "shortRegain": 1
    },
    {
     "t": "saveDc",
     "ability": "spell"
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "channel-divinity",
     "label": "Göttliche Macht fokussieren",
     "count": {
      "column": "channel-divinity"
     },
     "rest": "long",
     "shortRegain": 1
    },
    {
     "t": "saveDc",
     "ability": "spell"
    },
    {
     "t": "optionAction",
     "name": "Göttlicher Funke",
     "activation": "action",
     "cost": {
      "uses": "channel-divinity",
      "n": 1
     },
     "text": "1W8 + Wei heilen oder als Schaden (ab Stufe 7, 13, 18 ein W8 mehr)"
    },
    {
     "t": "optionAction",
     "name": "Untote vertreiben",
     "activation": "action",
     "cost": {
      "uses": "channel-divinity",
      "n": 1
     }
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "channel-divinity",
     "label": "Göttliche Macht fokussieren",
     "count": {
      "column": "channel-divinity"
     },
     "rest": "long",
     "shortRegain": 1
    },
    {
     "t": "saveDc",
     "ability": "spell"
    },
    {
     "t": "healFrom",
     "dice": "1W8",
     "bonus": [
      {
       "ability": "wis"
      }
     ],
     "uses": "channel-divinity",
     "activation": "action",
     "label": "Göttlicher Funke"
    },
    {
     "t": "healFrom",
     "dice": "2W8",
     "bonus": [
      {
       "ability": "wis"
      }
     ],
     "uses": "channel-divinity",
     "activation": "action",
     "label": "Göttlicher Funke",
     "level": 7
    },
    {
     "t": "healFrom",
     "dice": "3W8",
     "bonus": [
      {
       "ability": "wis"
      }
     ],
     "uses": "channel-divinity",
     "activation": "action",
     "label": "Göttlicher Funke",
     "level": 13
    },
    {
     "t": "healFrom",
     "dice": "4W8",
     "bonus": [
      {
       "ability": "wis"
      }
     ],
     "uses": "channel-divinity",
     "activation": "action",
     "label": "Göttlicher Funke",
     "level": 18
    },
    {
     "t": "note",
     "text": "Göttlicher Funke: derselbe Wurf geht auch als gleißender oder nekrotischer Schaden (Konstitutionsrettungswurf, Erfolg halbiert)."
    },
    {
     "t": "optionAction",
     "name": "Untote vertreiben",
     "activation": "action",
     "cost": {
      "uses": "channel-divinity",
      "n": 1
     }
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:cleric/divine-intervention": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:cleric/divine-order": [
  {
   "effects": [],
   "choices": [
    {
     "id": "order",
     "label": "Göttliche Ordnung",
     "count": 1,
     "from": {
      "from": "list",
      "options": [
       {
        "id": "protector",
        "label": "Beschützer",
        "effects": [
         {
          "t": "prof",
          "what": "weapon",
          "ids": [
           "martial"
          ]
         },
         {
          "t": "prof",
          "what": "armor",
          "ids": [
           "heavy"
          ]
         }
        ]
       },
       {
        "id": "thaumaturge",
        "label": "Thaumaturg",
        "effects": [
         {
          "t": "note",
          "text": "Bonus auf Intelligenzwürfe (Arkane Kunde, Religion) in Höhe des Weisheitsmodifikators (mindestens +1)."
         }
        ],
        "choices": [
         {
          "id": "order-cantrip",
          "label": "Zusätzlicher Zaubertrick",
          "count": 1,
          "from": {
           "from": "spells",
           "classPage": "srd-5.2.1:classes:cleric",
           "minLevel": 0,
           "maxLevel": 0,
           "mode": "known"
          }
         }
        ]
       }
      ]
     }
    }
   ]
  }
 ],
 "srd-5.2.1:classes:cleric/epic-boon": [
  {
   "effects": [],
   "choices": [
    {
     "id": "feat",
     "label": "Epische Gabe",
     "count": 1,
     "from": {
      "from": "pages",
      "variant": "feat",
      "featCategory": "epic-boon"
     }
    }
   ]
  }
 ],
 "srd-5.2.1:classes:cleric/life-domain/disciple-of-life": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:cleric/life-domain/preserve-life": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "action",
     "activation": "action",
     "uses": "channel-divinity"
    },
    {
     "t": "note",
     "text": "Heilt bis zu 5 × Klerikerstufe, aufgeteilt; höchstens bis zur Hälfte der Höchst-TP."
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "healFrom",
     "bonus": [
      {
       "classLevel": 5
      }
     ],
     "uses": "channel-divinity",
     "activation": "action"
    },
    {
     "t": "note",
     "text": "Auf blutige Ziele aufteilen; höchstens bis zur Hälfte ihrer Höchst-TP."
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:cleric/life-domain/supreme-healing": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "spellBonus",
     "to": "heal",
     "max": true
    },
    {
     "t": "note",
     "text": "Gilt auch für Göttliche Macht fokussieren."
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:cleric/sear-undead": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "saveDc",
     "ability": "spell",
     "save": "wis"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:druid/ability-score-improvement": [
  {
   "effects": [],
   "choices": [
    {
     "id": "feat",
     "label": "Talent",
     "count": 1,
     "from": {
      "from": "pages",
      "variant": "feat",
      "featCategory": "general"
     }
    }
   ]
  }
 ],
 "srd-5.2.1:classes:druid/archdruid": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:druid/circle-of-the-land/lands-aid": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "action",
     "activation": "action",
     "uses": "wild-shape"
    },
    {
     "t": "saveDc",
     "ability": "spell",
     "save": "con"
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "healFrom",
     "dice": "2W6",
     "uses": "wild-shape",
     "activation": "action"
    },
    {
     "t": "healFrom",
     "dice": "3W6",
     "uses": "wild-shape",
     "activation": "action",
     "level": 10
    },
    {
     "t": "healFrom",
     "dice": "4W6",
     "uses": "wild-shape",
     "activation": "action",
     "level": 14
    },
    {
     "t": "saveDc",
     "ability": "spell",
     "save": "con"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:druid/circle-of-the-land/natural-recovery": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "natural-recovery-spell",
     "label": "Zirkelzauber ohne Platz",
     "count": 1,
     "rest": "long"
    },
    {
     "t": "uses",
     "id": "natural-recovery",
     "label": "Plätze bei Kurzer Rast",
     "count": 1,
     "rest": "long"
    },
    {
     "t": "note",
     "text": "Plätze zusammen bis zur halben Druidenstufe (aufgerundet), keiner ab dem 6. Grad."
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "natural-recovery-spell",
     "label": "Zirkelzauber ohne Platz",
     "count": 1,
     "rest": "long"
    },
    {
     "t": "uses",
     "id": "natural-recovery",
     "label": "Plätze bei Kurzer Rast",
     "count": 1,
     "rest": "long"
    },
    {
     "t": "slotRecovery",
     "upTo": "halfClassLevel",
     "maxLevel": 5,
     "rest": "short",
     "uses": "natural-recovery"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:druid/circle-of-the-land/natures-sanctuary": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:druid/circle-of-the-land/natures-ward": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:druid/elemental-fury": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [],
   "choices": [
    {
     "id": "elemental-fury",
     "label": "Elementare Wut",
     "count": 1,
     "from": {
      "from": "list",
      "options": [
       {
        "id": "potent-spellcasting",
        "label": "Verstärkte Zaubertricks",
        "effects": [
         {
          "t": "note",
          "text": "Weisheitsmodifikator auf den Schaden von Druidenzaubertricks."
         }
        ]
       },
       {
        "id": "primal-strike",
        "label": "Urschlag",
        "effects": [
         {
          "t": "note",
          "text": "Einmal je Zug +1W8 Blitz, Feuer, Kälte oder Schall bei einem Treffer (ab Stufe 15: 2W8)."
         }
        ]
       }
      ]
     }
    }
   ]
  }
 ],
 "srd-5.2.1:classes:druid/epic-boon": [
  {
   "effects": [],
   "choices": [
    {
     "id": "feat",
     "label": "Epische Gabe",
     "count": 1,
     "from": {
      "from": "pages",
      "variant": "feat",
      "featCategory": "epic-boon"
     }
    }
   ]
  }
 ],
 "srd-5.2.1:classes:druid/primal-order": [
  {
   "effects": [],
   "choices": [
    {
     "id": "order",
     "label": "Urtümliche Ordnung",
     "count": 1,
     "from": {
      "from": "list",
      "options": [
       {
        "id": "magician",
        "label": "Magier",
        "effects": [
         {
          "t": "note",
          "text": "Bonus auf Intelligenzwürfe (Arkane Kunde, Naturkunde) in Höhe des Weisheitsmodifikators (mindestens +1)."
         }
        ],
        "choices": [
         {
          "id": "order-cantrip",
          "label": "Zusätzlicher Zaubertrick",
          "count": 1,
          "from": {
           "from": "spells",
           "classPage": "srd-5.2.1:classes:druid",
           "minLevel": 0,
           "maxLevel": 0,
           "mode": "known"
          }
         }
        ]
       },
       {
        "id": "warden",
        "label": "Wächter",
        "effects": [
         {
          "t": "prof",
          "what": "weapon",
          "ids": [
           "martial"
          ]
         },
         {
          "t": "prof",
          "what": "armor",
          "ids": [
           "medium"
          ]
         }
        ]
       }
      ]
     }
    }
   ]
  }
 ],
 "srd-5.2.1:classes:druid/wild-companion": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:druid/wild-resurgence": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "wild-resurgence",
     "label": "Tiergestalt gegen Platz 1. Grades",
     "count": 1,
     "rest": "long"
    },
    {
     "t": "action",
     "activation": "other",
     "uses": "wild-resurgence"
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "wild-resurgence",
     "label": "Tiergestalt gegen Platz 1. Grades",
     "count": 1,
     "rest": "long"
    },
    {
     "t": "refill",
     "target": "wild-shape",
     "by": {
      "slotMin": 1
     }
    },
    {
     "t": "slotRecovery",
     "upTo": 1,
     "maxLevel": 1,
     "uses": "wild-resurgence",
     "cost": {
      "uses": "wild-shape",
      "n": 1
     },
     "label": "Platz 1. Grades gegen Tiergestalt"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:druid/wild-shape": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "wild-shape",
     "label": "Tiergestalt",
     "count": {
      "column": "wild-shape"
     },
     "rest": "long",
     "shortRegain": 1
    },
    {
     "t": "action",
     "activation": "bonus",
     "uses": "wild-shape"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:fighter/ability-score-improvement": [
  {
   "effects": [],
   "choices": [
    {
     "id": "feat",
     "label": "Talent",
     "count": 1,
     "from": {
      "from": "pages",
      "variant": "feat",
      "featCategory": "general"
     }
    }
   ]
  }
 ],
 "srd-5.2.1:classes:fighter/champion/improved-critical": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:fighter/champion/remarkable-athlete": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:fighter/champion/superior-critical": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:fighter/champion/survivor": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:fighter/epic-boon": [
  {
   "effects": [],
   "choices": [
    {
     "id": "feat",
     "label": "Epische Gabe",
     "count": 1,
     "from": {
      "from": "pages",
      "variant": "feat",
      "featCategory": "epic-boon"
     }
    }
   ]
  }
 ],
 "srd-5.2.1:classes:fighter/indomitable": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "indomitable",
     "label": "Unbeugsamkeit",
     "count": 1,
     "rest": "long"
    },
    {
     "t": "uses",
     "id": "indomitable",
     "label": "Unbeugsamkeit",
     "count": 2,
     "rest": "long",
     "level": 13
    },
    {
     "t": "uses",
     "id": "indomitable",
     "label": "Unbeugsamkeit",
     "count": 3,
     "rest": "long",
     "level": 17
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:fighter/tactical-mind": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:fighter/tactical-shift": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:monk/ability-score-improvement": [
  {
   "effects": [],
   "choices": [
    {
     "id": "feat",
     "label": "Talent",
     "count": 1,
     "from": {
      "from": "pages",
      "variant": "feat",
      "featCategory": "general"
     }
    }
   ]
  }
 ],
 "srd-5.2.1:classes:monk/deflect-attacks": [
  {
   "effects": [
    {
     "t": "action",
     "activation": "reaction"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:monk/disciplined-survivor": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "prof",
     "what": "save",
     "ids": [
      "str",
      "dex",
      "con",
      "int",
      "wis",
      "cha"
     ]
    },
    {
     "t": "action",
     "activation": "other",
     "uses": "focus"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:monk/epic-boon": [
  {
   "effects": [],
   "choices": [
    {
     "id": "feat",
     "label": "Epische Gabe",
     "count": 1,
     "from": {
      "from": "pages",
      "variant": "feat",
      "featCategory": "epic-boon"
     }
    }
   ]
  }
 ],
 "srd-5.2.1:classes:monk/heightened-focus": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "tempHp",
     "column": "martial-arts",
     "rolls": 2,
     "uses": "focus",
     "activation": "bonus",
     "label": "Geduldige Verteidigung"
    },
    {
     "t": "note",
     "text": "Schlaghagel: drei Angriffe; Windschritt: eine Kreatur mitnehmen."
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:monk/martial-arts": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "columnValue",
     "column": "martial-arts",
     "label": "Kampfkunst-Würfel"
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "columnValue",
     "column": "martial-arts",
     "label": "Kampfkunst-Würfel"
    },
    {
     "t": "attackStyle",
     "weapons": "monk",
     "unarmed": true,
     "abilities": [
      "dex"
     ],
     "column": "martial-arts",
     "unarmored": true
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:monk/monks-focus": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "focus",
     "label": "Fokuspunkte",
     "count": {
      "column": "focus-points"
     },
     "rest": "short"
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "focus",
     "label": "Fokuspunkte",
     "count": {
      "column": "focus-points"
     },
     "rest": "short"
    },
    {
     "t": "saveDc",
     "ability": "wis"
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "focus",
     "label": "Fokuspunkte",
     "count": {
      "column": "focus-points"
     },
     "rest": "short"
    },
    {
     "t": "saveDc",
     "ability": "wis"
    },
    {
     "t": "optionAction",
     "name": "Schlaghagel",
     "activation": "bonus",
     "cost": {
      "uses": "focus",
      "n": 1
     },
     "text": "zwei waffenlose Angriffe"
    },
    {
     "t": "optionAction",
     "name": "Geduldige Verteidigung",
     "activation": "bonus",
     "cost": {
      "uses": "focus",
      "n": 1
     },
     "text": "Rückzug und Ausweichen; ohne Punkt nur Rückzug"
    },
    {
     "t": "optionAction",
     "name": "Windschritt",
     "activation": "bonus",
     "cost": {
      "uses": "focus",
      "n": 1
     },
     "text": "Rückzug und Spurt, Sprung doppelt; ohne Punkt nur Spurt"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:monk/perfect-focus": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:monk/slow-fall": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:monk/stunning-strike": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "action",
     "activation": "other",
     "uses": "focus"
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "action",
     "activation": "other",
     "uses": "focus"
    },
    {
     "t": "saveDc",
     "ability": "wis",
     "save": "con"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:monk/superior-defense": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "action",
     "activation": "other"
    },
    {
     "t": "note",
     "text": "Kostet 3 Fokuspunkte – selbst abziehen."
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "optionAction",
     "name": "Überlegene Verteidigung",
     "activation": "other",
     "cost": {
      "uses": "focus",
      "n": 3
     },
     "text": "resistent gegen alles außer Energieschaden"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:monk/unarmored-movement": [
  {
   "effects": [
    {
     "t": "speed",
     "mode": "walk",
     "meters": 3,
     "op": "add"
    },
    {
     "t": "speed",
     "mode": "walk",
     "meters": 1.5,
     "op": "add",
     "level": 6
    },
    {
     "t": "speed",
     "mode": "walk",
     "meters": 1.5,
     "op": "add",
     "level": 10
    },
    {
     "t": "speed",
     "mode": "walk",
     "meters": 1.5,
     "op": "add",
     "level": 14
    },
    {
     "t": "speed",
     "mode": "walk",
     "meters": 1.5,
     "op": "add",
     "level": 18
    },
    {
     "t": "note",
     "text": "Gilt nur ohne Rüstung und Schild."
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:monk/uncanny-metabolism": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "uncanny-metabolism",
     "label": "Unglaublicher Stoffwechsel",
     "count": 1,
     "rest": "long"
    },
    {
     "t": "action",
     "activation": "other",
     "uses": "uncanny-metabolism"
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "uncanny-metabolism",
     "label": "Unglaublicher Stoffwechsel",
     "count": 1,
     "rest": "long"
    },
    {
     "t": "action",
     "activation": "other",
     "uses": "uncanny-metabolism"
    },
    {
     "t": "columnValue",
     "column": "martial-arts",
     "label": "Kampfkunst-Würfel"
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "uncanny-metabolism",
     "label": "Unglaublicher Stoffwechsel",
     "count": 1,
     "rest": "long"
    },
    {
     "t": "healFrom",
     "column": "martial-arts",
     "bonus": [
      {
       "classLevel": 1
      }
     ],
     "uses": "uncanny-metabolism"
    },
    {
     "t": "columnValue",
     "column": "martial-arts",
     "label": "Kampfkunst-Würfel"
    },
    {
     "t": "note",
     "text": "Bei der Initiative: dazu alle Fokuspunkte zurück."
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:monk/warrior-of-the-open-hand/fleet-step": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:monk/warrior-of-the-open-hand/open-hand-technique": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:monk/warrior-of-the-open-hand/quivering-palm": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "action",
     "activation": "other"
    },
    {
     "t": "note",
     "text": "Kostet 4 Fokuspunkte – selbst abziehen."
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:monk/warrior-of-the-open-hand/wholeness-of-body": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "wholeness-of-body",
     "label": "Unversehrtheit des Körpers",
     "count": {
      "ability": "wis"
     },
     "rest": "long"
    },
    {
     "t": "action",
     "activation": "bonus",
     "uses": "wholeness-of-body"
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "wholeness-of-body",
     "label": "Unversehrtheit des Körpers",
     "count": {
      "ability": "wis"
     },
     "rest": "long"
    },
    {
     "t": "action",
     "activation": "bonus",
     "uses": "wholeness-of-body"
    },
    {
     "t": "columnValue",
     "column": "martial-arts",
     "label": "Kampfkunst-Würfel"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:paladin/ability-score-improvement": [
  {
   "effects": [],
   "choices": [
    {
     "id": "feat",
     "label": "Talent",
     "count": 1,
     "from": {
      "from": "pages",
      "variant": "feat",
      "featCategory": "general"
     }
    }
   ]
  }
 ],
 "srd-5.2.1:classes:paladin/abjure-foes": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "action",
     "activation": "action",
     "uses": "channel-divinity"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:paladin/aura-of-courage": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:paladin/aura-of-protection": [
  {
   "effects": [
    {
     "t": "saveNote",
     "abilities": "all",
     "text": "Bonus in Höhe deines Charisma-Modifikators (mindestens +1), auch für Verbündete in der Aura"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:paladin/channel-divinity": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "channel-divinity",
     "label": "Göttliche Macht fokussieren",
     "count": {
      "column": "channel-divinity"
     },
     "rest": "long",
     "shortRegain": 1
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "channel-divinity",
     "label": "Göttliche Macht fokussieren",
     "count": {
      "column": "channel-divinity"
     },
     "rest": "long",
     "shortRegain": 1
    },
    {
     "t": "saveDc",
     "ability": "spell"
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "channel-divinity",
     "label": "Göttliche Macht fokussieren",
     "count": {
      "column": "channel-divinity"
     },
     "rest": "long",
     "shortRegain": 1
    },
    {
     "t": "saveDc",
     "ability": "spell"
    },
    {
     "t": "optionAction",
     "name": "Göttliches Gespür",
     "activation": "bonus",
     "cost": {
      "uses": "channel-divinity",
      "n": 1
     }
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:paladin/epic-boon": [
  {
   "effects": [],
   "choices": [
    {
     "id": "feat",
     "label": "Epische Gabe",
     "count": 1,
     "from": {
      "from": "pages",
      "variant": "feat",
      "featCategory": "epic-boon"
     }
    }
   ]
  }
 ],
 "srd-5.2.1:classes:paladin/faithful-steed": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:paladin/fighting-style": [
  {
   "effects": [],
   "choices": [
    {
     "id": "style",
     "label": "Kampfstil",
     "count": 1,
     "from": {
      "from": "list",
      "options": [
       {
        "id": "feat",
        "label": "Kampfstil-Talent",
        "effects": [],
        "choices": [
         {
          "id": "style-feat",
          "label": "Kampfstil",
          "count": 1,
          "from": {
           "from": "pages",
           "variant": "feat",
           "featCategory": "fighting-style"
          }
         }
        ]
       },
       {
        "id": "blessed-warrior",
        "label": "Gesegneter Krieger",
        "effects": [],
        "choices": [
         {
          "id": "blessed-cantrips",
          "label": "Zaubertricks",
          "count": 2,
          "from": {
           "from": "spells",
           "classPage": "srd-5.2.1:classes:cleric",
           "minLevel": 0,
           "maxLevel": 0,
           "mode": "known",
           "ability": "cha"
          }
         }
        ]
       }
      ]
     }
    }
   ]
  }
 ],
 "srd-5.2.1:classes:paladin/oath-of-devotion/aura-of-devotion": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:paladin/oath-of-devotion/holy-nimbus": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "holy-nimbus",
     "label": "Heiliger Nimbus",
     "count": 1,
     "rest": "long"
    },
    {
     "t": "action",
     "activation": "bonus",
     "uses": "holy-nimbus"
    },
    {
     "t": "note",
     "text": "Auch neu nutzbar gegen einen Zauberplatz des 5. Grades."
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "holy-nimbus",
     "label": "Heiliger Nimbus",
     "count": 1,
     "rest": "long"
    },
    {
     "t": "action",
     "activation": "bonus",
     "uses": "holy-nimbus"
    },
    {
     "t": "refill",
     "target": "holy-nimbus",
     "by": {
      "slotMin": 5
     }
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:paladin/oath-of-devotion/sacred-weapon": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "action",
     "activation": "other",
     "uses": "channel-divinity"
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "action",
     "activation": "other",
     "uses": "channel-divinity"
    },
    {
     "t": "note",
     "text": "Zehn Minuten: Angriffswürfe mit der Waffe + Cha (mindestens +1), Schaden auf Wunsch gleißend."
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:paladin/paladins-smite": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:paladin/radiant-strikes": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:paladin/restoring-touch": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:ranger/ability-score-improvement": [
  {
   "effects": [],
   "choices": [
    {
     "id": "feat",
     "label": "Talent",
     "count": 1,
     "from": {
      "from": "pages",
      "variant": "feat",
      "featCategory": "general"
     }
    }
   ]
  }
 ],
 "srd-5.2.1:classes:ranger/epic-boon": [
  {
   "effects": [],
   "choices": [
    {
     "id": "feat",
     "label": "Epische Gabe",
     "count": 1,
     "from": {
      "from": "pages",
      "variant": "feat",
      "featCategory": "epic-boon"
     }
    }
   ]
  }
 ],
 "srd-5.2.1:classes:ranger/feral-senses": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:ranger/fighting-style": [
  {
   "effects": [],
   "choices": [
    {
     "id": "style",
     "label": "Kampfstil",
     "count": 1,
     "from": {
      "from": "list",
      "options": [
       {
        "id": "feat",
        "label": "Kampfstil-Talent",
        "effects": [],
        "choices": [
         {
          "id": "style-feat",
          "label": "Kampfstil",
          "count": 1,
          "from": {
           "from": "pages",
           "variant": "feat",
           "featCategory": "fighting-style"
          }
         }
        ]
       },
       {
        "id": "druidic-warrior",
        "label": "Druidischer Krieger",
        "effects": [],
        "choices": [
         {
          "id": "druidic-cantrips",
          "label": "Zaubertricks",
          "count": 2,
          "from": {
           "from": "spells",
           "classPage": "srd-5.2.1:classes:druid",
           "minLevel": 0,
           "maxLevel": 0,
           "mode": "known",
           "ability": "wis"
          }
         }
        ]
       }
      ]
     }
    }
   ]
  }
 ],
 "srd-5.2.1:classes:ranger/foe-slayer": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:ranger/hunter/defensive-tactics": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:ranger/hunter/hunters-prey": [
  {
   "effects": [],
   "choices": [
    {
     "id": "prey",
     "label": "Beute des Jägers",
     "count": 1,
     "from": {
      "from": "list",
      "options": [
       {
        "id": "hordenbrecher",
        "label": "Hordenbrecher",
        "effects": []
       },
       {
        "id": "kolossschlaechter",
        "label": "Kolossschlächter",
        "effects": []
       }
      ]
     }
    }
   ]
  }
 ],
 "srd-5.2.1:classes:ranger/hunter/superior-hunters-defense": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "action",
     "activation": "reaction"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:ranger/natures-veil": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "natures-veil",
     "label": "Naturschleier",
     "count": {
      "ability": "wis"
     },
     "rest": "long"
    },
    {
     "t": "action",
     "activation": "bonus",
     "uses": "natures-veil"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:ranger/precise-hunter": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:ranger/relentless-hunter": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:ranger/roving": [
  {
   "effects": [
    {
     "t": "speed",
     "mode": "walk",
     "meters": 3,
     "op": "add"
    },
    {
     "t": "speedEqual",
     "mode": "climb",
     "factor": 1
    },
    {
     "t": "speedEqual",
     "mode": "swim",
     "factor": 1
    },
    {
     "t": "note",
     "text": "Gilt nicht in schwerer Rüstung."
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:ranger/tireless": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "tireless",
     "label": "Temporäre TP",
     "count": {
      "ability": "wis"
     },
     "rest": "long"
    },
    {
     "t": "action",
     "activation": "action",
     "uses": "tireless"
    },
    {
     "t": "note",
     "text": "Temporäre TP: 1W8 + Weisheitsmodifikator."
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "tireless",
     "label": "Temporäre TP",
     "count": {
      "ability": "wis"
     },
     "rest": "long"
    },
    {
     "t": "tempHp",
     "dice": "1W8",
     "bonus": [
      {
       "ability": "wis"
      }
     ],
     "min": 1,
     "uses": "tireless",
     "activation": "action"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:rogue/ability-score-improvement": [
  {
   "effects": [],
   "choices": [
    {
     "id": "feat",
     "label": "Talent",
     "count": 1,
     "from": {
      "from": "pages",
      "variant": "feat",
      "featCategory": "general"
     }
    }
   ]
  }
 ],
 "srd-5.2.1:classes:rogue/cunning-strike": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "columnValue",
     "column": "sneak-attack",
     "label": "Hinterhältiger Angriff"
    },
    {
     "t": "saveDc",
     "ability": "dex"
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "columnValue",
     "column": "sneak-attack",
     "label": "Hinterhältiger Angriff"
    },
    {
     "t": "saveDc",
     "ability": "dex"
    },
    {
     "t": "optionAction",
     "name": "Fällen",
     "activation": "other",
     "text": "kostet 1W6 Hinterhältiger Angriff"
    },
    {
     "t": "optionAction",
     "name": "Gift",
     "activation": "other",
     "text": "kostet 1W6 Hinterhältiger Angriff"
    },
    {
     "t": "optionAction",
     "name": "Zurückziehen",
     "activation": "other",
     "text": "kostet 1W6 Hinterhältiger Angriff"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:rogue/devious-strikes": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "optionAction",
     "name": "Irritieren",
     "activation": "other",
     "text": "kostet 2W6 Hinterhältiger Angriff"
    },
    {
     "t": "optionAction",
     "name": "Lahmlegen",
     "activation": "other",
     "text": "kostet 6W6 Hinterhältiger Angriff"
    },
    {
     "t": "optionAction",
     "name": "Verdunkeln",
     "activation": "other",
     "text": "kostet 3W6 Hinterhältiger Angriff"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:rogue/epic-boon": [
  {
   "effects": [],
   "choices": [
    {
     "id": "feat",
     "label": "Epische Gabe",
     "count": 1,
     "from": {
      "from": "pages",
      "variant": "feat",
      "featCategory": "epic-boon"
     }
    }
   ]
  }
 ],
 "srd-5.2.1:classes:rogue/reliable-talent": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:rogue/slippery-mind": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:rogue/sneak-attack": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "columnValue",
     "column": "sneak-attack",
     "label": "Schaden"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:rogue/steady-aim": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "action",
     "activation": "bonus"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:rogue/stroke-of-luck": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:rogue/thief/fast-hands": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:rogue/thief/supreme-sneak": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:rogue/thief/use-magic-device": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "note",
     "text": "Einstimmung auf bis zu vier Gegenstände."
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:sorcerer/ability-score-improvement": [
  {
   "effects": [],
   "choices": [
    {
     "id": "feat",
     "label": "Talent",
     "count": 1,
     "from": {
      "from": "pages",
      "variant": "feat",
      "featCategory": "general"
     }
    }
   ]
  }
 ],
 "srd-5.2.1:classes:sorcerer/draconic-sorcery/dragon-companion": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:sorcerer/draconic-sorcery/dragon-wings": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "dragon-wings",
     "label": "Drachenflügel",
     "count": 1,
     "rest": "long"
    },
    {
     "t": "action",
     "activation": "bonus",
     "uses": "dragon-wings"
    },
    {
     "t": "note",
     "text": "Auch neu nutzbar gegen 3 Zaubereipunkte."
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "dragon-wings",
     "label": "Drachenflügel",
     "count": 1,
     "rest": "long"
    },
    {
     "t": "action",
     "activation": "bonus",
     "uses": "dragon-wings"
    },
    {
     "t": "refill",
     "target": "dragon-wings",
     "by": {
      "uses": "sorcery-points",
      "cost": 3
     }
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:sorcerer/draconic-sorcery/elemental-affinity": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "note",
     "text": "Charismamodifikator auf einen Schadenswurf von Zaubern dieser Art."
    }
   ],
   "choices": [
    {
     "id": "affinity",
     "label": "Schadensart",
     "count": 1,
     "from": {
      "from": "list",
      "options": [
       {
        "id": "acid",
        "label": "Säure",
        "effects": [
         {
          "t": "resist",
          "damage": [
           "acid"
          ]
         }
        ]
       },
       {
        "id": "cold",
        "label": "Kälte",
        "effects": [
         {
          "t": "resist",
          "damage": [
           "cold"
          ]
         }
        ]
       },
       {
        "id": "fire",
        "label": "Feuer",
        "effects": [
         {
          "t": "resist",
          "damage": [
           "fire"
          ]
         }
        ]
       },
       {
        "id": "lightning",
        "label": "Blitz",
        "effects": [
         {
          "t": "resist",
          "damage": [
           "lightning"
          ]
         }
        ]
       },
       {
        "id": "poison",
        "label": "Gift",
        "effects": [
         {
          "t": "resist",
          "damage": [
           "poison"
          ]
         }
        ]
       }
      ]
     }
    }
   ]
  }
 ],
 "srd-5.2.1:classes:sorcerer/epic-boon": [
  {
   "effects": [],
   "choices": [
    {
     "id": "feat",
     "label": "Epische Gabe",
     "count": 1,
     "from": {
      "from": "pages",
      "variant": "feat",
      "featCategory": "epic-boon"
     }
    }
   ]
  }
 ],
 "srd-5.2.1:classes:sorcerer/font-of-magic": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "sorcery-points",
     "label": "Zaubereipunkte",
     "count": {
      "column": "sorcery-points"
     },
     "rest": "long"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:sorcerer/innate-sorcery": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "innate-sorcery",
     "label": "Intuitive Zauberei",
     "count": 2,
     "rest": "long"
    },
    {
     "t": "action",
     "activation": "bonus",
     "uses": "innate-sorcery"
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "innate-sorcery",
     "label": "Intuitive Zauberei",
     "count": 2,
     "rest": "long"
    },
    {
     "t": "action",
     "activation": "bonus",
     "uses": "innate-sorcery"
    },
    {
     "t": "spellBonus",
     "to": "dc",
     "amount": 1,
     "classOnly": true,
     "note": "solange Intuitive Zauberei wirkt; dazu Vorteil auf Zauberangriffe"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:sorcerer/metamagic": [
  {
   "effects": [],
   "choices": [
    {
     "id": "metamagic",
     "label": "Metamagie",
     "count": 2,
     "from": {
      "from": "list",
      "options": [
       {
        "id": "bedachter-zauber",
        "label": "Bedachter Zauber",
        "effects": []
       },
       {
        "id": "beschleunigter-zauber",
        "label": "Beschleunigter Zauber",
        "effects": []
       },
       {
        "id": "gespiegelter-zauber",
        "label": "Gespiegelter Zauber",
        "effects": []
       },
       {
        "id": "konzentrierter-zauber",
        "label": "Konzentrierter Zauber",
        "effects": []
       },
       {
        "id": "maechtiger-zauber",
        "label": "Mächtiger Zauber",
        "effects": []
       },
       {
        "id": "subtiler-zauber",
        "label": "Subtiler Zauber",
        "effects": []
       },
       {
        "id": "verlaengerter-zauber",
        "label": "Verlängerter Zauber",
        "effects": []
       },
       {
        "id": "verwandelter-zauber",
        "label": "Verwandelter Zauber",
        "effects": []
       },
       {
        "id": "weitreichender-zauber",
        "label": "Weitreichender Zauber",
        "effects": []
       },
       {
        "id": "zielsuchzauber",
        "label": "Zielsuchzauber",
        "effects": []
       }
      ]
     }
    }
   ]
  }
 ],
 "srd-5.2.1:classes:sorcerer/sorcerous-restoration": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "sorcerous-restoration",
     "label": "Zaubereiauffrischung",
     "count": 1,
     "rest": "long"
    },
    {
     "t": "note",
     "text": "Bei Kurzer Rast Zaubereipunkte bis zur halben Zaubererstufe zurück."
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:sorcerer/sorcery-incarnate": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:warlock/ability-score-improvement": [
  {
   "effects": [],
   "choices": [
    {
     "id": "feat",
     "label": "Talent",
     "count": 1,
     "from": {
      "from": "pages",
      "variant": "feat",
      "featCategory": "general"
     }
    }
   ]
  }
 ],
 "srd-5.2.1:classes:warlock/contact-patron": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:warlock/eldritch-invocations": [
  {
   "effects": [],
   "choices": [
    {
     "id": "invocations",
     "label": "Schauerliche Anrufungen",
     "count": {
      "column": "invocations"
     },
     "from": {
      "from": "list",
      "options": [
       {
        "id": "aufsteigender-schritt",
        "label": "Aufsteigender Schritt",
        "effects": [],
        "text": "Voraussetzung: Ab 5. Hexenmeisterstufe"
       },
       {
        "id": "ausserweltlicher-sprung",
        "label": "Außerweltlicher Sprung",
        "effects": [],
        "text": "Voraussetzung: Ab 2. Hexenmeisterstufe"
       },
       {
        "id": "duerstende-klinge",
        "label": "Dürstende Klinge",
        "effects": [],
        "text": "Voraussetzung: Ab 5. Hexenmeisterstufe, Anrufung Pakt der Klinge"
       },
       {
        "id": "gabe-der-beschuetzer",
        "label": "Gabe der Beschützer",
        "effects": [],
        "text": "Voraussetzung: Ab 9. Hexenmeisterstufe, Anrufung Pakt des Buches"
       },
       {
        "id": "gabe-des-kettenmeisters",
        "label": "Gabe des Kettenmeisters",
        "effects": [],
        "text": "Voraussetzung: Ab 5. Hexenmeisterstufe, Anrufung Pakt der Kette"
       },
       {
        "id": "gabe-der-tiefen",
        "label": "Gabe der Tiefen",
        "effects": [
         {
          "t": "speedEqual",
          "mode": "swim",
          "factor": 1
         }
        ],
        "text": "Voraussetzung: Ab 5. Hexenmeisterstufe"
       },
       {
        "id": "gedankenblick",
        "label": "Gedankenblick",
        "effects": [],
        "text": "Voraussetzung: Ab 5. Hexenmeisterstufe"
       },
       {
        "id": "grabesfluestern",
        "label": "Grabesflüstern",
        "effects": [],
        "text": "Voraussetzung: Ab 7. Hexenmeisterstufe"
       },
       {
        "id": "hexensicht",
        "label": "Hexensicht",
        "effects": [],
        "text": "Voraussetzung: Ab 15. Hexenmeisterstufe"
       },
       {
        "id": "lebenstrinker",
        "label": "Lebenstrinker",
        "effects": [],
        "text": "Voraussetzung: Ab 9. Hexenmeisterstufe, Anrufung Pakt der Klinge"
       },
       {
        "id": "lektionen-der-aeltesten",
        "label": "Lektionen der Ältesten",
        "effects": [],
        "text": "Voraussetzung: Ab 2. Hexenmeisterstufe"
       },
       {
        "id": "maske-der-vielen-gesichter",
        "label": "Maske der vielen Gesichter",
        "effects": [],
        "text": "Voraussetzung: Ab 2. Hexenmeisterstufe"
       },
       {
        "id": "meister-der-myriaden-formen",
        "label": "Meister der myriaden Formen",
        "effects": [],
        "text": "Voraussetzung: Ab 5. Hexenmeisterstufe"
       },
       {
        "id": "mit-den-schatten-verschmelzen",
        "label": "Mit den Schatten verschmelzen",
        "effects": [],
        "text": "Voraussetzung: Ab 5. Hexenmeisterstufe"
       },
       {
        "id": "neblige-visionen",
        "label": "Neblige Visionen",
        "effects": [],
        "text": "Voraussetzung: Ab 2. Hexenmeisterstufe"
       },
       {
        "id": "pakt-des-buches",
        "label": "Pakt des Buches",
        "effects": []
       },
       {
        "id": "pakt-der-kette",
        "label": "Pakt der Kette",
        "effects": []
       },
       {
        "id": "pakt-der-klinge",
        "label": "Pakt der Klinge",
        "effects": []
       },
       {
        "id": "qualvoller-strahl",
        "label": "Qualvoller Strahl",
        "effects": [],
        "text": "Voraussetzung: Ab 2. Hexenmeisterstufe, ein Hexenmeisterzaubertrick, der Schaden bewirkt"
       },
       {
        "id": "schattenruestung",
        "label": "Schattenrüstung",
        "effects": []
       },
       {
        "id": "schauerliches-niederstrecken",
        "label": "Schauerliches Niederstrecken",
        "effects": [],
        "text": "Voraussetzung: Ab 5. Hexenmeisterstufe, Anrufung Pakt der Klinge"
       },
       {
        "id": "schauerlicher-verstand",
        "label": "Schauerlicher Verstand",
        "effects": []
       },
       {
        "id": "teufelssicht",
        "label": "Teufelssicht",
        "effects": [],
        "text": "Voraussetzung: Ab 2. Hexenmeisterstufe"
       },
       {
        "id": "unheimlicher-speer",
        "label": "Unheimlicher Speer",
        "effects": [],
        "text": "Voraussetzung: Ab 2. Hexenmeisterstufe, ein Hexenmeisterzaubertrick, der Schaden bewirkt"
       },
       {
        "id": "unholdische-vitalitaet",
        "label": "Unholdische Vitalität",
        "effects": [],
        "text": "Voraussetzung: Ab 2. Hexenmeisterstufe"
       },
       {
        "id": "verschlingende-klinge",
        "label": "Verschlingende Klinge",
        "effects": [],
        "text": "Voraussetzung: Ab 12. Hexenmeisterstufe, Anrufung Dürstende Klinge"
       },
       {
        "id": "visionen-von-fernen-gefilden",
        "label": "Visionen von fernen Gefilden",
        "effects": [],
        "text": "Voraussetzung: Ab 9. Hexenmeisterstufe"
       },
       {
        "id": "zurueckdraengender-strahl",
        "label": "Zurückdrängender Strahl",
        "effects": [],
        "text": "Voraussetzung: Ab 2. Hexenmeisterstufe, ein Hexenmeisterzaubertrick, der Schaden über einen Angriffswurf bewirkt"
       }
      ]
     }
    }
   ]
  },
  {
   "effects": [],
   "choices": [
    {
     "id": "invocations",
     "label": "Schauerliche Anrufungen",
     "count": {
      "column": "invocations"
     },
     "from": {
      "from": "list",
      "options": [
       {
        "id": "aufsteigender-schritt",
        "label": "Aufsteigender Schritt",
        "effects": [],
        "text": "Voraussetzung: Ab 5. Hexenmeisterstufe"
       },
       {
        "id": "ausserweltlicher-sprung",
        "label": "Außerweltlicher Sprung",
        "effects": [],
        "text": "Voraussetzung: Ab 2. Hexenmeisterstufe"
       },
       {
        "id": "duerstende-klinge",
        "label": "Dürstende Klinge",
        "effects": [],
        "text": "Voraussetzung: Ab 5. Hexenmeisterstufe, Anrufung Pakt der Klinge"
       },
       {
        "id": "gabe-der-beschuetzer",
        "label": "Gabe der Beschützer",
        "effects": [],
        "text": "Voraussetzung: Ab 9. Hexenmeisterstufe, Anrufung Pakt des Buches"
       },
       {
        "id": "gabe-des-kettenmeisters",
        "label": "Gabe des Kettenmeisters",
        "effects": [],
        "text": "Voraussetzung: Ab 5. Hexenmeisterstufe, Anrufung Pakt der Kette"
       },
       {
        "id": "gabe-der-tiefen",
        "label": "Gabe der Tiefen",
        "effects": [
         {
          "t": "speedEqual",
          "mode": "swim",
          "factor": 1
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:water-breathing",
          "mode": "prepared",
          "uses": "water-breathing"
         },
         {
          "t": "uses",
          "id": "water-breathing",
          "label": "Wasser atmen ohne Platz",
          "count": 1,
          "rest": "long"
         }
        ],
        "text": "Voraussetzung: Ab 5. Hexenmeisterstufe"
       },
       {
        "id": "gedankenblick",
        "label": "Gedankenblick",
        "effects": [],
        "text": "Voraussetzung: Ab 5. Hexenmeisterstufe"
       },
       {
        "id": "grabesfluestern",
        "label": "Grabesflüstern",
        "effects": [],
        "text": "Voraussetzung: Ab 7. Hexenmeisterstufe"
       },
       {
        "id": "hexensicht",
        "label": "Hexensicht",
        "effects": [
         {
          "t": "sense",
          "sense": "truesight",
          "meters": 9
         }
        ],
        "text": "Voraussetzung: Ab 15. Hexenmeisterstufe"
       },
       {
        "id": "lebenstrinker",
        "label": "Lebenstrinker",
        "effects": [],
        "text": "Voraussetzung: Ab 9. Hexenmeisterstufe, Anrufung Pakt der Klinge"
       },
       {
        "id": "lektionen-der-aeltesten",
        "label": "Lektionen der Ältesten",
        "effects": [],
        "text": "Voraussetzung: Ab 2. Hexenmeisterstufe",
        "choices": [
         {
          "id": "lessons-feat",
          "label": "Herkunftstalent",
          "count": 1,
          "from": {
           "from": "pages",
           "variant": "feat",
           "featCategory": "origin"
          }
         }
        ]
       },
       {
        "id": "maske-der-vielen-gesichter",
        "label": "Maske der vielen Gesichter",
        "effects": [],
        "text": "Voraussetzung: Ab 2. Hexenmeisterstufe"
       },
       {
        "id": "meister-der-myriaden-formen",
        "label": "Meister der myriaden Formen",
        "effects": [],
        "text": "Voraussetzung: Ab 5. Hexenmeisterstufe"
       },
       {
        "id": "mit-den-schatten-verschmelzen",
        "label": "Mit den Schatten verschmelzen",
        "effects": [],
        "text": "Voraussetzung: Ab 5. Hexenmeisterstufe"
       },
       {
        "id": "neblige-visionen",
        "label": "Neblige Visionen",
        "effects": [],
        "text": "Voraussetzung: Ab 2. Hexenmeisterstufe"
       },
       {
        "id": "pakt-des-buches",
        "label": "Pakt des Buches",
        "effects": []
       },
       {
        "id": "pakt-der-kette",
        "label": "Pakt der Kette",
        "effects": [
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:find-familiar",
          "mode": "known"
         },
         {
          "t": "note",
          "text": "Vertrauten finden ohne Zauberplatz als Magie-Aktion."
         }
        ]
       },
       {
        "id": "pakt-der-klinge",
        "label": "Pakt der Klinge",
        "effects": []
       },
       {
        "id": "qualvoller-strahl",
        "label": "Qualvoller Strahl",
        "effects": [],
        "text": "Voraussetzung: Ab 2. Hexenmeisterstufe, ein Hexenmeisterzaubertrick, der Schaden bewirkt"
       },
       {
        "id": "schattenruestung",
        "label": "Schattenrüstung",
        "effects": []
       },
       {
        "id": "schauerliches-niederstrecken",
        "label": "Schauerliches Niederstrecken",
        "effects": [],
        "text": "Voraussetzung: Ab 5. Hexenmeisterstufe, Anrufung Pakt der Klinge"
       },
       {
        "id": "schauerlicher-verstand",
        "label": "Schauerlicher Verstand",
        "effects": [
         {
          "t": "saveNote",
          "abilities": [
           "con"
          ],
          "text": "Vorteil beim Aufrechterhalten der Konzentration"
         }
        ]
       },
       {
        "id": "teufelssicht",
        "label": "Teufelssicht",
        "effects": [
         {
          "t": "sense",
          "sense": "darkvision",
          "meters": 36
         },
         {
          "t": "note",
          "text": "Normale Sicht auch in magischer Dunkelheit."
         }
        ],
        "text": "Voraussetzung: Ab 2. Hexenmeisterstufe"
       },
       {
        "id": "unheimlicher-speer",
        "label": "Unheimlicher Speer",
        "effects": [],
        "text": "Voraussetzung: Ab 2. Hexenmeisterstufe, ein Hexenmeisterzaubertrick, der Schaden bewirkt"
       },
       {
        "id": "unholdische-vitalitaet",
        "label": "Unholdische Vitalität",
        "effects": [],
        "text": "Voraussetzung: Ab 2. Hexenmeisterstufe"
       },
       {
        "id": "verschlingende-klinge",
        "label": "Verschlingende Klinge",
        "effects": [],
        "text": "Voraussetzung: Ab 12. Hexenmeisterstufe, Anrufung Dürstende Klinge"
       },
       {
        "id": "visionen-von-fernen-gefilden",
        "label": "Visionen von fernen Gefilden",
        "effects": [],
        "text": "Voraussetzung: Ab 9. Hexenmeisterstufe"
       },
       {
        "id": "zurueckdraengender-strahl",
        "label": "Zurückdrängender Strahl",
        "effects": [],
        "text": "Voraussetzung: Ab 2. Hexenmeisterstufe, ein Hexenmeisterzaubertrick, der Schaden über einen Angriffswurf bewirkt"
       }
      ]
     }
    }
   ]
  },
  {
   "effects": [],
   "choices": [
    {
     "id": "invocations",
     "label": "Schauerliche Anrufungen",
     "count": {
      "column": "invocations"
     },
     "from": {
      "from": "list",
      "options": [
       {
        "id": "aufsteigender-schritt",
        "label": "Aufsteigender Schritt",
        "effects": [],
        "text": "Voraussetzung: Ab 5. Hexenmeisterstufe"
       },
       {
        "id": "ausserweltlicher-sprung",
        "label": "Außerweltlicher Sprung",
        "effects": [],
        "text": "Voraussetzung: Ab 2. Hexenmeisterstufe"
       },
       {
        "id": "duerstende-klinge",
        "label": "Dürstende Klinge",
        "effects": [],
        "text": "Voraussetzung: Ab 5. Hexenmeisterstufe, Anrufung Pakt der Klinge"
       },
       {
        "id": "gabe-der-beschuetzer",
        "label": "Gabe der Beschützer",
        "effects": [],
        "text": "Voraussetzung: Ab 9. Hexenmeisterstufe, Anrufung Pakt des Buches"
       },
       {
        "id": "gabe-des-kettenmeisters",
        "label": "Gabe des Kettenmeisters",
        "effects": [
         {
          "t": "saveDc",
          "ability": "spell"
         }
        ],
        "text": "Voraussetzung: Ab 5. Hexenmeisterstufe, Anrufung Pakt der Kette"
       },
       {
        "id": "gabe-der-tiefen",
        "label": "Gabe der Tiefen",
        "effects": [
         {
          "t": "speedEqual",
          "mode": "swim",
          "factor": 1
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:water-breathing",
          "mode": "prepared",
          "uses": "water-breathing"
         },
         {
          "t": "uses",
          "id": "water-breathing",
          "label": "Wasser atmen ohne Platz",
          "count": 1,
          "rest": "long"
         }
        ],
        "text": "Voraussetzung: Ab 5. Hexenmeisterstufe"
       },
       {
        "id": "gedankenblick",
        "label": "Gedankenblick",
        "effects": [],
        "text": "Voraussetzung: Ab 5. Hexenmeisterstufe"
       },
       {
        "id": "grabesfluestern",
        "label": "Grabesflüstern",
        "effects": [],
        "text": "Voraussetzung: Ab 7. Hexenmeisterstufe"
       },
       {
        "id": "hexensicht",
        "label": "Hexensicht",
        "effects": [
         {
          "t": "sense",
          "sense": "truesight",
          "meters": 9
         }
        ],
        "text": "Voraussetzung: Ab 15. Hexenmeisterstufe"
       },
       {
        "id": "lebenstrinker",
        "label": "Lebenstrinker",
        "effects": [],
        "text": "Voraussetzung: Ab 9. Hexenmeisterstufe, Anrufung Pakt der Klinge"
       },
       {
        "id": "lektionen-der-aeltesten",
        "label": "Lektionen der Ältesten",
        "effects": [],
        "text": "Voraussetzung: Ab 2. Hexenmeisterstufe",
        "choices": [
         {
          "id": "lessons-feat",
          "label": "Herkunftstalent",
          "count": 1,
          "from": {
           "from": "pages",
           "variant": "feat",
           "featCategory": "origin"
          }
         }
        ]
       },
       {
        "id": "maske-der-vielen-gesichter",
        "label": "Maske der vielen Gesichter",
        "effects": [],
        "text": "Voraussetzung: Ab 2. Hexenmeisterstufe"
       },
       {
        "id": "meister-der-myriaden-formen",
        "label": "Meister der myriaden Formen",
        "effects": [],
        "text": "Voraussetzung: Ab 5. Hexenmeisterstufe"
       },
       {
        "id": "mit-den-schatten-verschmelzen",
        "label": "Mit den Schatten verschmelzen",
        "effects": [],
        "text": "Voraussetzung: Ab 5. Hexenmeisterstufe"
       },
       {
        "id": "neblige-visionen",
        "label": "Neblige Visionen",
        "effects": [],
        "text": "Voraussetzung: Ab 2. Hexenmeisterstufe"
       },
       {
        "id": "pakt-des-buches",
        "label": "Pakt des Buches",
        "effects": []
       },
       {
        "id": "pakt-der-kette",
        "label": "Pakt der Kette",
        "effects": [
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:find-familiar",
          "mode": "known"
         },
         {
          "t": "note",
          "text": "Vertrauten finden ohne Zauberplatz als Magie-Aktion."
         }
        ]
       },
       {
        "id": "pakt-der-klinge",
        "label": "Pakt der Klinge",
        "effects": []
       },
       {
        "id": "qualvoller-strahl",
        "label": "Qualvoller Strahl",
        "effects": [],
        "text": "Voraussetzung: Ab 2. Hexenmeisterstufe, ein Hexenmeisterzaubertrick, der Schaden bewirkt"
       },
       {
        "id": "schattenruestung",
        "label": "Schattenrüstung",
        "effects": []
       },
       {
        "id": "schauerliches-niederstrecken",
        "label": "Schauerliches Niederstrecken",
        "effects": [],
        "text": "Voraussetzung: Ab 5. Hexenmeisterstufe, Anrufung Pakt der Klinge"
       },
       {
        "id": "schauerlicher-verstand",
        "label": "Schauerlicher Verstand",
        "effects": [
         {
          "t": "saveNote",
          "abilities": [
           "con"
          ],
          "text": "Vorteil beim Aufrechterhalten der Konzentration"
         }
        ]
       },
       {
        "id": "teufelssicht",
        "label": "Teufelssicht",
        "effects": [
         {
          "t": "sense",
          "sense": "darkvision",
          "meters": 36
         },
         {
          "t": "note",
          "text": "Normale Sicht auch in magischer Dunkelheit."
         }
        ],
        "text": "Voraussetzung: Ab 2. Hexenmeisterstufe"
       },
       {
        "id": "unheimlicher-speer",
        "label": "Unheimlicher Speer",
        "effects": [],
        "text": "Voraussetzung: Ab 2. Hexenmeisterstufe, ein Hexenmeisterzaubertrick, der Schaden bewirkt"
       },
       {
        "id": "unholdische-vitalitaet",
        "label": "Unholdische Vitalität",
        "effects": [],
        "text": "Voraussetzung: Ab 2. Hexenmeisterstufe"
       },
       {
        "id": "verschlingende-klinge",
        "label": "Verschlingende Klinge",
        "effects": [],
        "text": "Voraussetzung: Ab 12. Hexenmeisterstufe, Anrufung Dürstende Klinge"
       },
       {
        "id": "visionen-von-fernen-gefilden",
        "label": "Visionen von fernen Gefilden",
        "effects": [],
        "text": "Voraussetzung: Ab 9. Hexenmeisterstufe"
       },
       {
        "id": "zurueckdraengender-strahl",
        "label": "Zurückdrängender Strahl",
        "effects": [],
        "text": "Voraussetzung: Ab 2. Hexenmeisterstufe, ein Hexenmeisterzaubertrick, der Schaden über einen Angriffswurf bewirkt"
       }
      ]
     }
    }
   ]
  },
  {
   "effects": [],
   "choices": [
    {
     "id": "invocations",
     "label": "Schauerliche Anrufungen",
     "count": {
      "column": "invocations"
     },
     "from": {
      "from": "list",
      "options": [
       {
        "id": "aufsteigender-schritt",
        "label": "Aufsteigender Schritt",
        "effects": [
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:levitate",
          "mode": "prepared"
         },
         {
          "t": "spellCast",
          "spell": "srd-5.2.1:spells:levitate",
          "note": "nur auf dich"
         }
        ],
        "text": "Voraussetzung: Ab 5. Hexenmeisterstufe"
       },
       {
        "id": "ausserweltlicher-sprung",
        "label": "Außerweltlicher Sprung",
        "effects": [
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:jump",
          "mode": "prepared"
         },
         {
          "t": "spellCast",
          "spell": "srd-5.2.1:spells:jump",
          "note": "nur auf dich"
         }
        ],
        "text": "Voraussetzung: Ab 2. Hexenmeisterstufe"
       },
       {
        "id": "duerstende-klinge",
        "label": "Dürstende Klinge",
        "effects": [
         {
          "t": "extraAttack",
          "count": 2
         },
         {
          "t": "note",
          "text": "Zwei Angriffe nur mit der Paktwaffe."
         }
        ],
        "text": "Voraussetzung: Ab 5. Hexenmeisterstufe, Anrufung Pakt der Klinge"
       },
       {
        "id": "gabe-der-beschuetzer",
        "label": "Gabe der Beschützer",
        "effects": [],
        "text": "Voraussetzung: Ab 9. Hexenmeisterstufe, Anrufung Pakt des Buches"
       },
       {
        "id": "gabe-des-kettenmeisters",
        "label": "Gabe des Kettenmeisters",
        "effects": [
         {
          "t": "saveDc",
          "ability": "spell"
         }
        ],
        "text": "Voraussetzung: Ab 5. Hexenmeisterstufe, Anrufung Pakt der Kette"
       },
       {
        "id": "gabe-der-tiefen",
        "label": "Gabe der Tiefen",
        "effects": [
         {
          "t": "speedEqual",
          "mode": "swim",
          "factor": 1
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:water-breathing",
          "mode": "prepared",
          "uses": "water-breathing"
         },
         {
          "t": "uses",
          "id": "water-breathing",
          "label": "Wasser atmen ohne Platz",
          "count": 1,
          "rest": "long"
         }
        ],
        "text": "Voraussetzung: Ab 5. Hexenmeisterstufe"
       },
       {
        "id": "gedankenblick",
        "label": "Gedankenblick",
        "effects": [],
        "text": "Voraussetzung: Ab 5. Hexenmeisterstufe"
       },
       {
        "id": "grabesfluestern",
        "label": "Grabesflüstern",
        "effects": [
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:speak-with-dead",
          "mode": "prepared"
         },
         {
          "t": "spellCast",
          "spell": "srd-5.2.1:spells:speak-with-dead"
         }
        ],
        "text": "Voraussetzung: Ab 7. Hexenmeisterstufe"
       },
       {
        "id": "hexensicht",
        "label": "Hexensicht",
        "effects": [
         {
          "t": "sense",
          "sense": "truesight",
          "meters": 9
         }
        ],
        "text": "Voraussetzung: Ab 15. Hexenmeisterstufe"
       },
       {
        "id": "lebenstrinker",
        "label": "Lebenstrinker",
        "effects": [
         {
          "t": "extraDamage",
          "on": "weapon",
          "dice": "1W6",
          "damage": [
           "radiant",
           "necrotic",
           "psychic"
          ],
          "label": "Lebenstrinker",
          "note": "einmal pro Zug bei einem Treffer mit der Paktwaffe; dazu einen Trefferwürfel + Kon heilen"
         }
        ],
        "text": "Voraussetzung: Ab 9. Hexenmeisterstufe, Anrufung Pakt der Klinge"
       },
       {
        "id": "lektionen-der-aeltesten",
        "label": "Lektionen der Ältesten",
        "effects": [],
        "text": "Voraussetzung: Ab 2. Hexenmeisterstufe",
        "repeatable": true,
        "choices": [
         {
          "id": "lessons-feat",
          "label": "Herkunftstalent",
          "count": 1,
          "from": {
           "from": "pages",
           "variant": "feat",
           "featCategory": "origin"
          }
         }
        ]
       },
       {
        "id": "maske-der-vielen-gesichter",
        "label": "Maske der vielen Gesichter",
        "effects": [
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:disguise-self",
          "mode": "prepared"
         },
         {
          "t": "spellCast",
          "spell": "srd-5.2.1:spells:disguise-self"
         }
        ],
        "text": "Voraussetzung: Ab 2. Hexenmeisterstufe"
       },
       {
        "id": "meister-der-myriaden-formen",
        "label": "Meister der myriaden Formen",
        "effects": [
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:alter-self",
          "mode": "prepared"
         },
         {
          "t": "spellCast",
          "spell": "srd-5.2.1:spells:alter-self"
         }
        ],
        "text": "Voraussetzung: Ab 5. Hexenmeisterstufe"
       },
       {
        "id": "mit-den-schatten-verschmelzen",
        "label": "Mit den Schatten verschmelzen",
        "effects": [
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:invisibility",
          "mode": "prepared"
         },
         {
          "t": "spellCast",
          "spell": "srd-5.2.1:spells:invisibility",
          "note": "nur auf dich, in dämmrigem Licht oder Dunkelheit"
         }
        ],
        "text": "Voraussetzung: Ab 5. Hexenmeisterstufe"
       },
       {
        "id": "neblige-visionen",
        "label": "Neblige Visionen",
        "effects": [
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:silent-image",
          "mode": "prepared"
         },
         {
          "t": "spellCast",
          "spell": "srd-5.2.1:spells:silent-image"
         }
        ],
        "text": "Voraussetzung: Ab 2. Hexenmeisterstufe"
       },
       {
        "id": "pakt-des-buches",
        "label": "Pakt des Buches",
        "effects": [],
        "choices": [
         {
          "id": "tome-cantrips",
          "label": "Zaubertricks im Buch",
          "count": 3,
          "from": {
           "from": "spells",
           "anyClass": true,
           "minLevel": 0,
           "maxLevel": 0,
           "mode": "known",
           "ability": "cha"
          }
         },
         {
          "id": "tome-rituals",
          "label": "Rituale im Buch (1. Grad)",
          "count": 2,
          "from": {
           "from": "spells",
           "anyClass": true,
           "ritual": true,
           "minLevel": 1,
           "maxLevel": 1,
           "mode": "prepared",
           "ability": "cha"
          }
         }
        ]
       },
       {
        "id": "pakt-der-kette",
        "label": "Pakt der Kette",
        "effects": [
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:find-familiar",
          "mode": "known"
         },
         {
          "t": "spellCast",
          "spell": "srd-5.2.1:spells:find-familiar",
          "note": "als Aktion"
         }
        ]
       },
       {
        "id": "pakt-der-klinge",
        "label": "Pakt der Klinge",
        "effects": [
         {
          "t": "attackStyle",
          "weapons": "choice",
          "choice": "pact-weapon",
          "abilities": [
           "cha"
          ]
         },
         {
          "t": "note",
          "text": "Schaden der Paktwaffe auf Wunsch gleißend, nekrotisch oder psychisch."
         }
        ],
        "choices": [
         {
          "id": "pact-weapon",
          "label": "Paktwaffe",
          "count": 1,
          "from": {
           "from": "weapons",
           "melee": true
          }
         }
        ]
       },
       {
        "id": "qualvoller-strahl",
        "label": "Qualvoller Strahl",
        "effects": [
         {
          "t": "spellBonus",
          "to": "damage",
          "amount": {
           "ability": "cha"
          },
          "choice": "agonizing"
         }
        ],
        "text": "Voraussetzung: Ab 2. Hexenmeisterstufe, ein Hexenmeisterzaubertrick, der Schaden bewirkt",
        "repeatable": true,
        "choices": [
         {
          "id": "agonizing",
          "label": "Zaubertrick",
          "count": 1,
          "from": {
           "from": "spells",
           "minLevel": 0,
           "maxLevel": 0,
           "mode": "known",
           "owned": true
          }
         }
        ]
       },
       {
        "id": "schattenruestung",
        "label": "Schattenrüstung",
        "effects": [
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:mage-armor",
          "mode": "prepared"
         },
         {
          "t": "spellCast",
          "spell": "srd-5.2.1:spells:mage-armor",
          "note": "nur auf dich"
         }
        ]
       },
       {
        "id": "schauerliches-niederstrecken",
        "label": "Schauerliches Niederstrecken",
        "effects": [],
        "text": "Voraussetzung: Ab 5. Hexenmeisterstufe, Anrufung Pakt der Klinge"
       },
       {
        "id": "schauerlicher-verstand",
        "label": "Schauerlicher Verstand",
        "effects": [
         {
          "t": "saveNote",
          "abilities": [
           "con"
          ],
          "text": "Vorteil beim Aufrechterhalten der Konzentration"
         }
        ]
       },
       {
        "id": "teufelssicht",
        "label": "Teufelssicht",
        "effects": [
         {
          "t": "sense",
          "sense": "darkvision",
          "meters": 36
         },
         {
          "t": "note",
          "text": "Normale Sicht auch in magischer Dunkelheit."
         }
        ],
        "text": "Voraussetzung: Ab 2. Hexenmeisterstufe"
       },
       {
        "id": "unheimlicher-speer",
        "label": "Unheimlicher Speer",
        "effects": [],
        "text": "Voraussetzung: Ab 2. Hexenmeisterstufe, ein Hexenmeisterzaubertrick, der Schaden bewirkt",
        "repeatable": true
       },
       {
        "id": "unholdische-vitalitaet",
        "label": "Unholdische Vitalität",
        "effects": [
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:false-life",
          "mode": "prepared"
         },
         {
          "t": "spellCast",
          "spell": "srd-5.2.1:spells:false-life",
          "note": "nur auf dich, höchstes Würfelergebnis"
         }
        ],
        "text": "Voraussetzung: Ab 2. Hexenmeisterstufe"
       },
       {
        "id": "verschlingende-klinge",
        "label": "Verschlingende Klinge",
        "effects": [
         {
          "t": "extraAttack",
          "count": 3
         },
         {
          "t": "note",
          "text": "Drei Angriffe nur mit der Paktwaffe."
         }
        ],
        "text": "Voraussetzung: Ab 12. Hexenmeisterstufe, Anrufung Dürstende Klinge"
       },
       {
        "id": "visionen-von-fernen-gefilden",
        "label": "Visionen von fernen Gefilden",
        "effects": [
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:arcane-eye",
          "mode": "prepared"
         },
         {
          "t": "spellCast",
          "spell": "srd-5.2.1:spells:arcane-eye"
         }
        ],
        "text": "Voraussetzung: Ab 9. Hexenmeisterstufe"
       },
       {
        "id": "zurueckdraengender-strahl",
        "label": "Zurückdrängender Strahl",
        "effects": [],
        "text": "Voraussetzung: Ab 2. Hexenmeisterstufe, ein Hexenmeisterzaubertrick, der Schaden über einen Angriffswurf bewirkt",
        "repeatable": true
       }
      ]
     }
    }
   ]
  }
 ],
 "srd-5.2.1:classes:warlock/eldritch-master": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:warlock/epic-boon": [
  {
   "effects": [],
   "choices": [
    {
     "id": "feat",
     "label": "Epische Gabe",
     "count": 1,
     "from": {
      "from": "pages",
      "variant": "feat",
      "featCategory": "epic-boon"
     }
    }
   ]
  }
 ],
 "srd-5.2.1:classes:warlock/fiend-patron/dark-ones-blessing": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:warlock/fiend-patron/dark-ones-own-luck": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:warlock/fiend-patron/fiendish-resilience": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:warlock/fiend-patron/hurl-through-hell": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "hurl-through-hell",
     "label": "Schlund des Wahnsinns",
     "count": 1,
     "rest": "long"
    },
    {
     "t": "action",
     "activation": "other",
     "uses": "hurl-through-hell"
    },
    {
     "t": "note",
     "text": "Auch neu nutzbar gegen einen Paktmagie-Platz."
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "hurl-through-hell",
     "label": "Schlund des Wahnsinns",
     "count": 1,
     "rest": "long"
    },
    {
     "t": "action",
     "activation": "other",
     "uses": "hurl-through-hell"
    },
    {
     "t": "note",
     "text": "Auch neu nutzbar gegen einen Paktmagie-Platz."
    },
    {
     "t": "saveDc",
     "ability": "spell",
     "save": "cha"
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "hurl-through-hell",
     "label": "Schlund des Wahnsinns",
     "count": 1,
     "rest": "long"
    },
    {
     "t": "action",
     "activation": "other",
     "uses": "hurl-through-hell"
    },
    {
     "t": "refill",
     "target": "hurl-through-hell",
     "by": {
      "slotMin": 1,
      "pact": true
     }
    },
    {
     "t": "saveDc",
     "ability": "spell",
     "save": "cha"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:warlock/magical-cunning": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "magical-cunning",
     "label": "Magische Raffinesse",
     "count": 1,
     "rest": "long"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:wizard/ability-score-improvement": [
  {
   "effects": [],
   "choices": [
    {
     "id": "feat",
     "label": "Talent",
     "count": 1,
     "from": {
      "from": "pages",
      "variant": "feat",
      "featCategory": "general"
     }
    }
   ]
  }
 ],
 "srd-5.2.1:classes:wizard/arcane-recovery": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "arcane-recovery",
     "label": "Arkane Erholung",
     "count": 1,
     "rest": "long"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:wizard/epic-boon": [
  {
   "effects": [],
   "choices": [
    {
     "id": "feat",
     "label": "Epische Gabe",
     "count": 1,
     "from": {
      "from": "pages",
      "variant": "feat",
      "featCategory": "epic-boon"
     }
    }
   ]
  }
 ],
 "srd-5.2.1:classes:wizard/evoker/empowered-evocation": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:wizard/evoker/evocation-savant": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:wizard/evoker/overchannel": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:classes:wizard/signature-spells": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "signature-1",
     "label": "Lieblingszauber 1",
     "count": 1,
     "rest": "short"
    },
    {
     "t": "uses",
     "id": "signature-2",
     "label": "Lieblingszauber 2",
     "count": 1,
     "rest": "short"
    }
   ],
   "choices": [
    {
     "id": "signature-1",
     "label": "Lieblingszauber 1",
     "count": 1,
     "from": {
      "from": "spells",
      "minLevel": 3,
      "maxLevel": 3,
      "mode": "prepared",
      "uses": "signature-1"
     }
    },
    {
     "id": "signature-2",
     "label": "Lieblingszauber 2",
     "count": 1,
     "from": {
      "from": "spells",
      "minLevel": 3,
      "maxLevel": 3,
      "mode": "prepared",
      "uses": "signature-2"
     }
    }
   ]
  }
 ],
 "srd-5.2.1:classes:wizard/spell-mastery": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:feats:boon-of-fate": [
  {
   "effects": [],
   "choices": [
    {
     "id": "ability",
     "label": "Attributswert",
     "count": 1,
     "from": {
      "from": "abilities",
      "amount": 1,
      "max": 30
     }
    }
   ]
  }
 ],
 "srd-5.2.1:feats:boon-of-spell-recall": [
  {
   "effects": [],
   "choices": [
    {
     "id": "ability",
     "label": "Attributswert",
     "count": 1,
     "from": {
      "from": "abilities",
      "amount": 1,
      "max": 30,
      "only": [
       "int",
       "wis",
       "cha"
      ]
     }
    }
   ]
  }
 ],
 "srd-5.2.1:feats:grappler": [
  {
   "effects": [],
   "choices": [
    {
     "id": "ability",
     "label": "Attributswert",
     "count": 1,
     "from": {
      "from": "abilities",
      "amount": 1,
      "max": 20,
      "only": [
       "str",
       "dex"
      ]
     }
    }
   ]
  }
 ],
 "srd-5.2.1:feats:great-weapon-fighting": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:feats:magic-initiate": [
  {
   "effects": [
    {
     "t": "note",
     "text": "Zauberliste: Druide, Kleriker oder Magier – die Zauber kommen alle aus derselben Liste."
    }
   ],
   "choices": [
    {
     "id": "cantrips",
     "label": "Zaubertricks",
     "count": 2,
     "from": {
      "from": "spells",
      "minLevel": 0,
      "maxLevel": 0,
      "mode": "known"
     }
    },
    {
     "id": "spell",
     "label": "Zauber des 1. Grades",
     "count": 1,
     "from": {
      "from": "spells",
      "minLevel": 1,
      "maxLevel": 1,
      "mode": "prepared"
     }
    },
    {
     "id": "ability",
     "label": "Zauberattribut",
     "count": 1,
     "from": {
      "from": "list",
      "options": [
       {
        "id": "int",
        "label": "Intelligenz",
        "effects": []
       },
       {
        "id": "wis",
        "label": "Weisheit",
        "effects": []
       },
       {
        "id": "cha",
        "label": "Charisma",
        "effects": []
       }
      ]
     }
    }
   ]
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "magic-initiate",
     "label": "Ohne Zauberplatz",
     "count": 1,
     "rest": "long"
    },
    {
     "t": "note",
     "text": "Zauberliste: Druide, Kleriker oder Magier – die Zauber kommen alle aus derselben Liste."
    }
   ],
   "choices": [
    {
     "id": "cantrips",
     "label": "Zaubertricks",
     "count": 2,
     "from": {
      "from": "spells",
      "minLevel": 0,
      "maxLevel": 0,
      "mode": "known"
     }
    },
    {
     "id": "spell",
     "label": "Zauber des 1. Grades",
     "count": 1,
     "from": {
      "from": "spells",
      "minLevel": 1,
      "maxLevel": 1,
      "mode": "prepared",
      "uses": "magic-initiate"
     }
    },
    {
     "id": "ability",
     "label": "Zauberattribut",
     "count": 1,
     "from": {
      "from": "list",
      "options": [
       {
        "id": "int",
        "label": "Intelligenz",
        "effects": []
       },
       {
        "id": "wis",
        "label": "Weisheit",
        "effects": []
       },
       {
        "id": "cha",
        "label": "Charisma",
        "effects": []
       }
      ]
     }
    }
   ]
  }
 ],
 "srd-5.2.1:feats:two-weapon-fighting": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:animated-shield": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:armor-of-invulnerability": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:arrow-catching-shield": [
  {
   "effects": [
    {
     "t": "note",
     "text": "RK +2 nur unter einer Bedingung – bitte selbst prüfen"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:belt-of-dwarvenkind": [
  {
   "effects": [
    {
     "t": "sense",
     "sense": "darkvision",
     "meters": 18
    },
    {
     "t": "resist",
     "damage": [
      "poison"
     ]
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:berserker-axe": [
  {
   "effects": [
    {
     "t": "itemWeapon",
     "attack": 1,
     "damage": 1
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:bracers-of-defense": [
  {
   "effects": [
    {
     "t": "note",
     "text": "RK +2 nur unter einer Bedingung – bitte selbst prüfen"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:cape-of-the-mountebank": [
  {
   "effects": [
    {
     "t": "spell",
     "spell": "srd-5.2.1:spells:dimension-door",
     "mode": "known"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:chime-of-opening": [
  {
   "effects": [
    {
     "t": "spell",
     "spell": "srd-5.2.1:spells:knock",
     "mode": "known"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:circlet-of-blasting": [
  {
   "effects": [
    {
     "t": "spell",
     "spell": "srd-5.2.1:spells:scorching-ray",
     "mode": "known"
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "spell",
     "spell": "srd-5.2.1:spells:scorching-ray",
     "mode": "known",
     "uses": "dawn"
    },
    {
     "t": "uses",
     "id": "dawn",
     "label": "Einmal bis zum Morgengrauen",
     "count": 1,
     "rest": "long"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:cloak-of-arachnida": [
  {
   "effects": [
    {
     "t": "spell",
     "spell": "srd-5.2.1:spells:web",
     "mode": "known"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:cloak-of-invisibility": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 3,
     "rest": "long",
     "regain": "1W3"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:cloak-of-the-bat": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "dawn",
     "label": "Einmal bis zum Morgengrauen",
     "count": 1,
     "rest": "long"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:crystal-ball-of-mind-reading": [
  {
   "effects": [
    {
     "t": "spell",
     "spell": "srd-5.2.1:spells:detect-thoughts",
     "mode": "known"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:crystal-ball-of-telepathy": [
  {
   "effects": [
    {
     "t": "spell",
     "spell": "srd-5.2.1:spells:suggestion",
     "mode": "known"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:cube-of-force": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 10,
     "rest": "long",
     "regain": "1W6"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:cubic-gate": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 3,
     "rest": "long",
     "regain": "1W3"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:dagger-of-venom": [
  {
   "effects": [
    {
     "t": "itemWeapon",
     "attack": 1,
     "damage": 1
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:dancing-sword": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:demon-armor": [
  {
   "effects": [
    {
     "t": "acBonus",
     "amount": 1
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:dragon-orb": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 7,
     "rest": "long",
     "regain": "1W4+3"
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 7,
     "rest": "long",
     "regain": "1W4+3"
    },
    {
     "t": "action",
     "activation": "action",
     "uses": "charges"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:dragon-scale-mail": [
  {
   "effects": [],
   "choices": [
    {
     "id": "damage",
     "label": "Schadensart",
     "count": 1,
     "from": {
      "from": "list",
      "options": [
       {
        "id": "acid",
        "label": "Säure",
        "effects": [
         {
          "t": "resist",
          "damage": [
           "acid"
          ]
         }
        ]
       },
       {
        "id": "bludgeoning",
        "label": "Wucht",
        "effects": [
         {
          "t": "resist",
          "damage": [
           "bludgeoning"
          ]
         }
        ]
       },
       {
        "id": "cold",
        "label": "Kälte",
        "effects": [
         {
          "t": "resist",
          "damage": [
           "cold"
          ]
         }
        ]
       },
       {
        "id": "fire",
        "label": "Feuer",
        "effects": [
         {
          "t": "resist",
          "damage": [
           "fire"
          ]
         }
        ]
       },
       {
        "id": "force",
        "label": "Energie",
        "effects": [
         {
          "t": "resist",
          "damage": [
           "force"
          ]
         }
        ]
       },
       {
        "id": "lightning",
        "label": "Blitz",
        "effects": [
         {
          "t": "resist",
          "damage": [
           "lightning"
          ]
         }
        ]
       },
       {
        "id": "necrotic",
        "label": "Nekrotisch",
        "effects": [
         {
          "t": "resist",
          "damage": [
           "necrotic"
          ]
         }
        ]
       },
       {
        "id": "piercing",
        "label": "Stich",
        "effects": [
         {
          "t": "resist",
          "damage": [
           "piercing"
          ]
         }
        ]
       },
       {
        "id": "poison",
        "label": "Gift",
        "effects": [
         {
          "t": "resist",
          "damage": [
           "poison"
          ]
         }
        ]
       },
       {
        "id": "psychic",
        "label": "Psychisch",
        "effects": [
         {
          "t": "resist",
          "damage": [
           "psychic"
          ]
         }
        ]
       },
       {
        "id": "radiant",
        "label": "Gleißend",
        "effects": [
         {
          "t": "resist",
          "damage": [
           "radiant"
          ]
         }
        ]
       },
       {
        "id": "slashing",
        "label": "Hieb",
        "effects": [
         {
          "t": "resist",
          "damage": [
           "slashing"
          ]
         }
        ]
       },
       {
        "id": "thunder",
        "label": "Schall",
        "effects": [
         {
          "t": "resist",
          "damage": [
           "thunder"
          ]
         }
        ]
       }
      ]
     }
    }
   ]
  }
 ],
 "srd-5.2.1:magicItems:dragon-slayer": [
  {
   "effects": [
    {
     "t": "itemWeapon",
     "attack": 1,
     "damage": 1
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:dwarven-plate": [
  {
   "effects": [
    {
     "t": "acBonus",
     "amount": 2
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:dwarven-thrower": [
  {
   "effects": [
    {
     "t": "itemWeapon",
     "attack": 3,
     "damage": 3
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:energy-bow": [
  {
   "effects": [
    {
     "t": "itemWeapon",
     "attack": 1,
     "damage": 1
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "itemWeapon",
     "attack": 1,
     "damage": 1
    },
    {
     "t": "action",
     "activation": "action"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:eyes-of-charming": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 3,
     "rest": "long",
     "regain": "alle"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:flame-tongue": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "action",
     "activation": "bonus"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:frost-brand": [
  {
   "effects": [
    {
     "t": "resist",
     "damage": [
      "fire"
     ]
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:gem-of-brightness": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 50,
     "rest": "long"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:gem-of-seeing": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 3,
     "rest": "long",
     "regain": "1W3"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:giant-slayer": [
  {
   "effects": [
    {
     "t": "itemWeapon",
     "attack": 1,
     "damage": 1
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:glamoured-studded-leather": [
  {
   "effects": [
    {
     "t": "acBonus",
     "amount": 1
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:gloves-of-swimming-and-climbing": [
  {
   "effects": [
    {
     "t": "speedEqual",
     "mode": "climb",
     "factor": 1
    },
    {
     "t": "speedEqual",
     "mode": "swim",
     "factor": 1
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:goggles-of-night": [
  {
   "effects": [
    {
     "t": "sense",
     "sense": "darkvision",
     "meters": 18
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:hammer-of-thunderbolts": [
  {
   "effects": [
    {
     "t": "itemWeapon",
     "attack": 1,
     "damage": 1
    },
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 5,
     "rest": "long",
     "regain": "1W4+1"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:helm-of-brilliance": [
  {
   "effects": [
    {
     "t": "resist",
     "damage": [
      "fire"
     ]
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:helm-of-telepathy": [
  {
   "effects": [
    {
     "t": "spell",
     "spell": "srd-5.2.1:spells:detect-thoughts",
     "mode": "known"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:holy-avenger": [
  {
   "effects": [
    {
     "t": "itemWeapon",
     "attack": 3,
     "damage": 3
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:javelin-of-lightning": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:luck-blade": [
  {
   "effects": [
    {
     "t": "itemWeapon",
     "attack": 1,
     "damage": 1
    },
    {
     "t": "saveBonus",
     "abilities": "all",
     "amount": 1
    },
    {
     "t": "spell",
     "spell": "srd-5.2.1:spells:wish",
     "mode": "known"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:mace-of-disruption": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:mace-of-terror": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 3,
     "rest": "long",
     "regain": "1W3"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:medallion-of-thoughts": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 5,
     "rest": "long",
     "regain": "1W4"
    },
    {
     "t": "spell",
     "spell": "srd-5.2.1:spells:detect-thoughts",
     "mode": "known",
     "uses": "charges"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:oathbow": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:periapt-of-health": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "dawn",
     "label": "Einmal bis zum Morgengrauen",
     "count": 1,
     "rest": "long"
    },
    {
     "t": "action",
     "activation": "action",
     "uses": "dawn"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:pipes-of-haunting": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 3,
     "rest": "long",
     "regain": "1W3"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:pipes-of-the-sewers": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 3,
     "rest": "long",
     "regain": "1W3"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:plate-armor-of-etherealness": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:quarterstaff-of-the-acrobat": [
  {
   "effects": [
    {
     "t": "itemWeapon",
     "attack": 2,
     "damage": 2
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "itemWeapon",
     "attack": 2,
     "damage": 2
    },
    {
     "t": "action",
     "activation": "bonus"
    },
    {
     "t": "action",
     "activation": "reaction"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:ring-of-animal-influence": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 3,
     "rest": "long",
     "regain": "1W3"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:ring-of-elemental-command": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 5,
     "rest": "long",
     "regain": "1W4+1"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:ring-of-evasion": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 3,
     "rest": "long",
     "regain": "1W3"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:ring-of-shooting-stars": [
  {
   "effects": [
    {
     "t": "spell",
     "spell": "srd-5.2.1:spells:light",
     "mode": "known"
    },
    {
     "t": "spell",
     "spell": "srd-5.2.1:spells:dancing-lights",
     "mode": "known"
    },
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 6,
     "rest": "long",
     "regain": "1W6"
    },
    {
     "t": "spell",
     "spell": "srd-5.2.1:spells:faerie-fire",
     "mode": "known",
     "uses": "charges"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:ring-of-spell-turning": [
  {
   "effects": [
    {
     "t": "action",
     "activation": "reaction"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:ring-of-the-ram": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 3,
     "rest": "long",
     "regain": "1W3"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:robe-of-eyes": [
  {
   "effects": [
    {
     "t": "sense",
     "sense": "darkvision",
     "meters": 36
    },
    {
     "t": "sense",
     "sense": "truesight",
     "meters": 36
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:robe-of-scintillating-colors": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 3,
     "rest": "long",
     "regain": "1W3"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:robe-of-stars": [
  {
   "effects": [
    {
     "t": "saveBonus",
     "abilities": "all",
     "amount": 1
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:robe-of-the-archmagi": [
  {
   "effects": [
    {
     "t": "acBase",
     "base": 15,
     "abilities": [
      "dex"
     ],
     "shield": true
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:rod-of-alertness": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "dawn",
     "label": "Einmal bis zum Morgengrauen",
     "count": 1,
     "rest": "long"
    },
    {
     "t": "action",
     "activation": "action",
     "uses": "dawn"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:rod-of-lordly-might": [
  {
   "effects": [
    {
     "t": "itemWeapon",
     "attack": 3,
     "damage": 3
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:rod-of-resurrection": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 5,
     "rest": "long",
     "regain": "1"
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 5,
     "rest": "long"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:scarab-of-protection": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 12,
     "rest": "long"
    },
    {
     "t": "acBonus",
     "amount": 1
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:scimitar-of-speed": [
  {
   "effects": [
    {
     "t": "itemWeapon",
     "attack": 2,
     "damage": 2
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:sending-stones": [
  {
   "effects": [
    {
     "t": "spell",
     "spell": "srd-5.2.1:spells:sending",
     "mode": "known"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:sentinel-shield": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:shield-of-the-cavalier": [
  {
   "effects": [
    {
     "t": "acBonus",
     "amount": 2
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:spellguard-shield": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:staff-of-charming": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 10,
     "rest": "long",
     "regain": "1W8+2"
    },
    {
     "t": "spell",
     "spell": "srd-5.2.1:spells:command",
     "mode": "known",
     "uses": "charges"
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 10,
     "rest": "long",
     "regain": "1W8+2"
    },
    {
     "t": "spell",
     "spell": "srd-5.2.1:spells:command",
     "mode": "known",
     "uses": "charges"
    },
    {
     "t": "uses",
     "id": "dawn",
     "label": "Einmal bis zum Morgengrauen",
     "count": 1,
     "rest": "long"
    },
    {
     "t": "action",
     "activation": "reaction",
     "uses": "dawn"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:staff-of-fire": [
  {
   "effects": [
    {
     "t": "resist",
     "damage": [
      "fire"
     ]
    },
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 10,
     "rest": "long",
     "regain": "1W6+4"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:staff-of-frost": [
  {
   "effects": [
    {
     "t": "resist",
     "damage": [
      "cold"
     ]
    },
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 10,
     "rest": "long",
     "regain": "1W6+4"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:staff-of-healing": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 10,
     "rest": "long",
     "regain": "1W6+4"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:staff-of-power": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 20,
     "rest": "long",
     "regain": "2W8+4"
    },
    {
     "t": "acBonus",
     "amount": 2
    },
    {
     "t": "saveBonus",
     "abilities": "all",
     "amount": 2
    },
    {
     "t": "itemWeapon",
     "attack": 2,
     "damage": 2
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 20,
     "rest": "long",
     "regain": "2W8+4"
    },
    {
     "t": "acBonus",
     "amount": 2
    },
    {
     "t": "saveBonus",
     "abilities": "all",
     "amount": 2
    },
    {
     "t": "action",
     "activation": "action",
     "uses": "charges"
    },
    {
     "t": "itemWeapon",
     "attack": 2,
     "damage": 2
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:staff-of-swarming-insects": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 10,
     "rest": "long",
     "regain": "1W6+4"
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 10,
     "rest": "long",
     "regain": "1W6+4"
    },
    {
     "t": "action",
     "activation": "action",
     "uses": "charges"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:staff-of-the-magi": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 50,
     "rest": "long",
     "regain": "4W6+2"
    },
    {
     "t": "itemWeapon",
     "attack": 2,
     "damage": 2
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 50,
     "rest": "long",
     "regain": "4W6+2"
    },
    {
     "t": "action",
     "activation": "reaction",
     "uses": "charges"
    },
    {
     "t": "action",
     "activation": "action",
     "uses": "charges"
    },
    {
     "t": "itemWeapon",
     "attack": 2,
     "damage": 2
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:staff-of-the-woodlands": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 6,
     "rest": "long",
     "regain": "1W6"
    },
    {
     "t": "itemWeapon",
     "attack": 2,
     "damage": 2
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 6,
     "rest": "long",
     "regain": "1W6"
    },
    {
     "t": "action",
     "activation": "action",
     "uses": "charges"
    },
    {
     "t": "itemWeapon",
     "attack": 2,
     "damage": 2
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:staff-of-thunder-and-lightning": [
  {
   "effects": [
    {
     "t": "itemWeapon",
     "attack": 2,
     "damage": 2
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:sun-blade": [
  {
   "effects": [
    {
     "t": "itemWeapon",
     "attack": 2,
     "damage": 2
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "itemWeapon",
     "attack": 2,
     "damage": 2
    },
    {
     "t": "action",
     "activation": "bonus"
    },
    {
     "t": "action",
     "activation": "action"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:sword-of-wounding": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:talisman-of-pure-good": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 7,
     "rest": "long"
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 7,
     "rest": "long"
    },
    {
     "t": "action",
     "activation": "action",
     "uses": "charges"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:talisman-of-the-sphere": [
  {
   "effects": [
    {
     "t": "action",
     "activation": "action"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:talisman-of-ultimate-evil": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 6,
     "rest": "long"
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 6,
     "rest": "long"
    },
    {
     "t": "action",
     "activation": "action",
     "uses": "charges"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:thunderous-greatclub": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "dawn",
     "label": "Einmal bis zum Morgengrauen",
     "count": 1,
     "rest": "long"
    },
    {
     "t": "action",
     "activation": "action",
     "uses": "dawn"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:trident-of-fish-command": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 3,
     "rest": "long",
     "regain": "1W3"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:vicious-weapon": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:wand-of-binding": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 7,
     "rest": "long",
     "regain": "1W6+1"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:wand-of-enemy-detection": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 7,
     "rest": "long",
     "regain": "1W6+1"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:wand-of-fear": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 7,
     "rest": "long",
     "regain": "1W6+1"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:wand-of-fireballs": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 7,
     "rest": "long",
     "regain": "1W6+1"
    },
    {
     "t": "spell",
     "spell": "srd-5.2.1:spells:fireball",
     "mode": "known",
     "uses": "charges"
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 7,
     "rest": "long",
     "regain": "1W6+1"
    },
    {
     "t": "spell",
     "spell": "srd-5.2.1:spells:fireball",
     "mode": "known",
     "uses": "charges"
    },
    {
     "t": "spellDc",
     "spell": "srd-5.2.1:spells:fireball",
     "dc": 15
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:wand-of-lightning-bolts": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 7,
     "rest": "long",
     "regain": "1W6+1"
    },
    {
     "t": "spell",
     "spell": "srd-5.2.1:spells:lightning-bolt",
     "mode": "known",
     "uses": "charges"
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 7,
     "rest": "long",
     "regain": "1W6+1"
    },
    {
     "t": "spell",
     "spell": "srd-5.2.1:spells:lightning-bolt",
     "mode": "known",
     "uses": "charges"
    },
    {
     "t": "spellDc",
     "spell": "srd-5.2.1:spells:lightning-bolt",
     "dc": 15
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:wand-of-magic-missiles": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 7,
     "rest": "long",
     "regain": "1W6+1"
    },
    {
     "t": "spell",
     "spell": "srd-5.2.1:spells:magic-missile",
     "mode": "known",
     "uses": "charges"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:wand-of-paralysis": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 7,
     "rest": "long",
     "regain": "1W6+1"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:wand-of-polymorph": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 7,
     "rest": "long",
     "regain": "1W6+1"
    },
    {
     "t": "spell",
     "spell": "srd-5.2.1:spells:polymorph",
     "mode": "known",
     "uses": "charges"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:wand-of-secrets": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 3,
     "rest": "long",
     "regain": "1W3"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:wand-of-web": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 7,
     "rest": "long",
     "regain": "1W6+1"
    },
    {
     "t": "spell",
     "spell": "srd-5.2.1:spells:web",
     "mode": "known",
     "uses": "charges"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:wand-of-wonder": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 7,
     "rest": "long",
     "regain": "1W6+1"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:wind-fan": [
  {
   "effects": [
    {
     "t": "spell",
     "spell": "srd-5.2.1:spells:gust-of-wind",
     "mode": "known"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:magicItems:winged-boots": [
  {
   "effects": [
    {
     "t": "uses",
     "id": "charges",
     "label": "Ladungen",
     "count": 4,
     "rest": "long",
     "regain": "1W4"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:species:dragonborn#drakonischer-flug": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "draconic-flight",
     "label": "Drakonischer Flug",
     "count": 1,
     "rest": "long"
    },
    {
     "t": "action",
     "activation": "bonus",
     "uses": "draconic-flight"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:species:dragonborn#odemwaffe": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "breath-weapon",
     "label": "Odemwaffe",
     "count": {
      "pb": true
     },
     "rest": "long"
    },
    {
     "t": "action",
     "activation": "action",
     "uses": "breath-weapon"
    },
    {
     "t": "note",
     "text": "Ersetzt einen Angriff der Angriffsaktion; SG 8 + Konstitutionsmodifikator + ÜB."
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "breath-weapon",
     "label": "Odemwaffe",
     "count": {
      "pb": true
     },
     "rest": "long"
    },
    {
     "t": "action",
     "activation": "action",
     "uses": "breath-weapon"
    },
    {
     "t": "note",
     "text": "Ersetzt einen Angriff der Angriffsaktion."
    },
    {
     "t": "saveDc",
     "ability": "con",
     "save": "dex"
    }
   ],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "breath-weapon",
     "label": "Odemwaffe",
     "count": {
      "pb": true
     },
     "rest": "long"
    },
    {
     "t": "action",
     "activation": "action",
     "uses": "breath-weapon"
    },
    {
     "t": "note",
     "text": "Ersetzt einen Angriff der Angriffsaktion."
    },
    {
     "t": "saveDc",
     "ability": "con",
     "save": "dex"
    },
    {
     "t": "extraDamage",
     "on": "feature",
     "dice": "1W10",
     "label": "Odemwaffe",
     "note": "Schadensart deiner Abstammung; bei Erfolg halber Schaden"
    },
    {
     "t": "extraDamage",
     "on": "feature",
     "dice": "2W10",
     "label": "Odemwaffe",
     "note": "Schadensart deiner Abstammung; bei Erfolg halber Schaden",
     "level": 5
    },
    {
     "t": "extraDamage",
     "on": "feature",
     "dice": "3W10",
     "label": "Odemwaffe",
     "note": "Schadensart deiner Abstammung; bei Erfolg halber Schaden",
     "level": 11
    },
    {
     "t": "extraDamage",
     "on": "feature",
     "dice": "4W10",
     "label": "Odemwaffe",
     "note": "Schadensart deiner Abstammung; bei Erfolg halber Schaden",
     "level": 17
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:species:dwarf#steingespuer": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "stonecunning",
     "label": "Steingespür",
     "count": {
      "pb": true
     },
     "rest": "long"
    },
    {
     "t": "action",
     "activation": "bonus",
     "uses": "stonecunning"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:species:dwarf#zwergische-unverwuestlichkeit": [
  {
   "effects": [
    {
     "t": "resist",
     "damage": [
      "poison"
     ]
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:species:elf#elfische-abstammung": [
  {
   "effects": [],
   "choices": [
    {
     "id": "lineage",
     "label": "Elfische Abstammung",
     "count": 1,
     "from": {
      "from": "list",
      "options": [
       {
        "id": "drow",
        "label": "Drow",
        "effects": [
         {
          "t": "sense",
          "sense": "darkvision",
          "meters": 36
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:dancing-lights",
          "mode": "known"
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:faerie-fire",
          "mode": "prepared",
          "level": 3
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:darkness",
          "mode": "prepared",
          "level": 5
         }
        ],
        "choices": [
         {
          "id": "drow-ability",
          "label": "Zauberattribut",
          "count": 1,
          "from": {
           "from": "list",
           "options": [
            {
             "id": "int",
             "label": "Intelligenz",
             "effects": []
            },
            {
             "id": "wis",
             "label": "Weisheit",
             "effects": []
            },
            {
             "id": "cha",
             "label": "Charisma",
             "effects": []
            }
           ]
          }
         }
        ]
       },
       {
        "id": "hochelf",
        "label": "Hochelf",
        "effects": [
         {
          "t": "note",
          "text": "Taschenspielerei nach jeder langen Rast gegen einen anderen Zaubertrick des Magiers tauschbar."
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:prestidigitation",
          "mode": "known"
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:detect-magic",
          "mode": "prepared",
          "level": 3
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:misty-step",
          "mode": "prepared",
          "level": 5
         }
        ],
        "choices": [
         {
          "id": "hochelf-ability",
          "label": "Zauberattribut",
          "count": 1,
          "from": {
           "from": "list",
           "options": [
            {
             "id": "int",
             "label": "Intelligenz",
             "effects": []
            },
            {
             "id": "wis",
             "label": "Weisheit",
             "effects": []
            },
            {
             "id": "cha",
             "label": "Charisma",
             "effects": []
            }
           ]
          }
         }
        ]
       },
       {
        "id": "waldelf",
        "label": "Waldelf",
        "effects": [
         {
          "t": "speed",
          "mode": "walk",
          "meters": 10,
          "op": "set"
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:druidcraft",
          "mode": "known"
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:longstrider",
          "mode": "prepared",
          "level": 3
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:pass-without-trace",
          "mode": "prepared",
          "level": 5
         }
        ],
        "choices": [
         {
          "id": "waldelf-ability",
          "label": "Zauberattribut",
          "count": 1,
          "from": {
           "from": "list",
           "options": [
            {
             "id": "int",
             "label": "Intelligenz",
             "effects": []
            },
            {
             "id": "wis",
             "label": "Weisheit",
             "effects": []
            },
            {
             "id": "cha",
             "label": "Charisma",
             "effects": []
            }
           ]
          }
         }
        ]
       }
      ]
     }
    }
   ]
  },
  {
   "effects": [],
   "choices": [
    {
     "id": "lineage",
     "label": "Elfische Abstammung",
     "count": 1,
     "from": {
      "from": "list",
      "options": [
       {
        "id": "drow",
        "label": "Drow",
        "effects": [
         {
          "t": "sense",
          "sense": "darkvision",
          "meters": 36
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:dancing-lights",
          "mode": "known"
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:faerie-fire",
          "mode": "prepared",
          "level": 3,
          "uses": "lineage-3"
         },
         {
          "t": "uses",
          "id": "lineage-3",
          "label": "Ohne Zauberplatz (3. Stufe)",
          "count": 1,
          "rest": "long",
          "level": 3
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:darkness",
          "mode": "prepared",
          "level": 5,
          "uses": "lineage-5"
         },
         {
          "t": "uses",
          "id": "lineage-5",
          "label": "Ohne Zauberplatz (5. Stufe)",
          "count": 1,
          "rest": "long",
          "level": 5
         }
        ],
        "choices": [
         {
          "id": "drow-ability",
          "label": "Zauberattribut",
          "count": 1,
          "from": {
           "from": "list",
           "options": [
            {
             "id": "int",
             "label": "Intelligenz",
             "effects": []
            },
            {
             "id": "wis",
             "label": "Weisheit",
             "effects": []
            },
            {
             "id": "cha",
             "label": "Charisma",
             "effects": []
            }
           ]
          }
         }
        ]
       },
       {
        "id": "hochelf",
        "label": "Hochelf",
        "effects": [
         {
          "t": "note",
          "text": "Taschenspielerei nach jeder langen Rast gegen einen anderen Zaubertrick des Magiers tauschbar."
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:prestidigitation",
          "mode": "known"
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:detect-magic",
          "mode": "prepared",
          "level": 3,
          "uses": "lineage-3"
         },
         {
          "t": "uses",
          "id": "lineage-3",
          "label": "Ohne Zauberplatz (3. Stufe)",
          "count": 1,
          "rest": "long",
          "level": 3
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:misty-step",
          "mode": "prepared",
          "level": 5,
          "uses": "lineage-5"
         },
         {
          "t": "uses",
          "id": "lineage-5",
          "label": "Ohne Zauberplatz (5. Stufe)",
          "count": 1,
          "rest": "long",
          "level": 5
         }
        ],
        "choices": [
         {
          "id": "hochelf-ability",
          "label": "Zauberattribut",
          "count": 1,
          "from": {
           "from": "list",
           "options": [
            {
             "id": "int",
             "label": "Intelligenz",
             "effects": []
            },
            {
             "id": "wis",
             "label": "Weisheit",
             "effects": []
            },
            {
             "id": "cha",
             "label": "Charisma",
             "effects": []
            }
           ]
          }
         }
        ]
       },
       {
        "id": "waldelf",
        "label": "Waldelf",
        "effects": [
         {
          "t": "speed",
          "mode": "walk",
          "meters": 10,
          "op": "set"
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:druidcraft",
          "mode": "known"
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:longstrider",
          "mode": "prepared",
          "level": 3,
          "uses": "lineage-3"
         },
         {
          "t": "uses",
          "id": "lineage-3",
          "label": "Ohne Zauberplatz (3. Stufe)",
          "count": 1,
          "rest": "long",
          "level": 3
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:pass-without-trace",
          "mode": "prepared",
          "level": 5,
          "uses": "lineage-5"
         },
         {
          "t": "uses",
          "id": "lineage-5",
          "label": "Ohne Zauberplatz (5. Stufe)",
          "count": 1,
          "rest": "long",
          "level": 5
         }
        ],
        "choices": [
         {
          "id": "waldelf-ability",
          "label": "Zauberattribut",
          "count": 1,
          "from": {
           "from": "list",
           "options": [
            {
             "id": "int",
             "label": "Intelligenz",
             "effects": []
            },
            {
             "id": "wis",
             "label": "Weisheit",
             "effects": []
            },
            {
             "id": "cha",
             "label": "Charisma",
             "effects": []
            }
           ]
          }
         }
        ]
       }
      ]
     }
    }
   ]
  }
 ],
 "srd-5.2.1:species:elf#feenblut": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:species:gnome#gnomische-abstammung": [
  {
   "effects": [],
   "choices": [
    {
     "id": "lineage",
     "label": "Gnomische Abstammung",
     "count": 1,
     "from": {
      "from": "list",
      "options": [
       {
        "id": "forest-gnome",
        "label": "Waldgnom",
        "effects": [
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:minor-illusion",
          "mode": "known"
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:speak-with-animals",
          "mode": "prepared"
         }
        ],
        "choices": [
         {
          "id": "forest-gnome-ability",
          "label": "Zauberattribut",
          "count": 1,
          "from": {
           "from": "list",
           "options": [
            {
             "id": "int",
             "label": "Intelligenz",
             "effects": []
            },
            {
             "id": "wis",
             "label": "Weisheit",
             "effects": []
            },
            {
             "id": "cha",
             "label": "Charisma",
             "effects": []
            }
           ]
          }
         }
        ]
       },
       {
        "id": "rock-gnome",
        "label": "Felsengnom",
        "effects": [
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:mending",
          "mode": "known"
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:prestidigitation",
          "mode": "known"
         }
        ],
        "choices": [
         {
          "id": "rock-gnome-ability",
          "label": "Zauberattribut",
          "count": 1,
          "from": {
           "from": "list",
           "options": [
            {
             "id": "int",
             "label": "Intelligenz",
             "effects": []
            },
            {
             "id": "wis",
             "label": "Weisheit",
             "effects": []
            },
            {
             "id": "cha",
             "label": "Charisma",
             "effects": []
            }
           ]
          }
         }
        ]
       }
      ]
     }
    }
   ]
  },
  {
   "effects": [],
   "choices": [
    {
     "id": "lineage",
     "label": "Gnomische Abstammung",
     "count": 1,
     "from": {
      "from": "list",
      "options": [
       {
        "id": "forest-gnome",
        "label": "Waldgnom",
        "effects": [
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:minor-illusion",
          "mode": "known"
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:speak-with-animals",
          "mode": "prepared",
          "uses": "forest-gnome"
         },
         {
          "t": "uses",
          "id": "forest-gnome",
          "label": "Mit Tieren sprechen ohne Platz",
          "count": {
           "pb": true
          },
          "rest": "long"
         }
        ],
        "choices": [
         {
          "id": "forest-gnome-ability",
          "label": "Zauberattribut",
          "count": 1,
          "from": {
           "from": "list",
           "options": [
            {
             "id": "int",
             "label": "Intelligenz",
             "effects": []
            },
            {
             "id": "wis",
             "label": "Weisheit",
             "effects": []
            },
            {
             "id": "cha",
             "label": "Charisma",
             "effects": []
            }
           ]
          }
         }
        ]
       },
       {
        "id": "rock-gnome",
        "label": "Felsengnom",
        "effects": [
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:mending",
          "mode": "known"
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:prestidigitation",
          "mode": "known"
         }
        ],
        "choices": [
         {
          "id": "rock-gnome-ability",
          "label": "Zauberattribut",
          "count": 1,
          "from": {
           "from": "list",
           "options": [
            {
             "id": "int",
             "label": "Intelligenz",
             "effects": []
            },
            {
             "id": "wis",
             "label": "Weisheit",
             "effects": []
            },
            {
             "id": "cha",
             "label": "Charisma",
             "effects": []
            }
           ]
          }
         }
        ]
       }
      ]
     }
    }
   ]
  }
 ],
 "srd-5.2.1:species:gnome#gnomische-gerissenheit": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:species:goliath#grosse-gestalt": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "large-form",
     "label": "Große Gestalt",
     "count": 1,
     "rest": "long"
    },
    {
     "t": "action",
     "activation": "bonus",
     "uses": "large-form"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:species:goliath#kraeftiger-koerperbau": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:species:goliath#riesische-abstammung": [
  {
   "effects": [],
   "choices": [
    {
     "id": "ancestry",
     "label": "Riesische Abstammung",
     "count": 1,
     "from": {
      "from": "list",
      "options": [
       {
        "id": "eiseskaelte-frostriese",
        "label": "Eiseskälte (Frostriese)",
        "effects": []
       },
       {
        "id": "felsenfestigkeit-steinriese",
        "label": "Felsenfestigkeit (Steinriese)",
        "effects": []
       },
       {
        "id": "feuersbrunst-feuerriese",
        "label": "Feuersbrunst (Feuerriese)",
        "effects": []
       },
       {
        "id": "huegelsturz-huegelriese",
        "label": "Hügelsturz (Hügelriese)",
        "effects": []
       },
       {
        "id": "sturmdonner-sturmriese",
        "label": "Sturmdonner (Sturmriese)",
        "effects": []
       },
       {
        "id": "wolkensprung-wolkenriese",
        "label": "Wolkensprung (Wolkenriese)",
        "effects": []
       }
      ]
     }
    }
   ]
  },
  {
   "effects": [],
   "choices": [
    {
     "id": "ancestry",
     "label": "Riesische Abstammung",
     "count": 1,
     "from": {
      "from": "list",
      "options": [
       {
        "id": "eiseskaelte-frostriese",
        "label": "Eiseskälte (Frostriese)",
        "effects": [
         {
          "t": "uses",
          "id": "giant-frost",
          "label": "Riesische Abstammung",
          "count": {
           "pb": true
          },
          "rest": "long"
         },
         {
          "t": "action",
          "activation": "other",
          "uses": "giant-frost"
         }
        ]
       },
       {
        "id": "felsenfestigkeit-steinriese",
        "label": "Felsenfestigkeit (Steinriese)",
        "effects": [
         {
          "t": "uses",
          "id": "giant-stone",
          "label": "Riesische Abstammung",
          "count": {
           "pb": true
          },
          "rest": "long"
         },
         {
          "t": "action",
          "activation": "reaction",
          "uses": "giant-stone"
         }
        ]
       },
       {
        "id": "feuersbrunst-feuerriese",
        "label": "Feuersbrunst (Feuerriese)",
        "effects": [
         {
          "t": "uses",
          "id": "giant-fire",
          "label": "Riesische Abstammung",
          "count": {
           "pb": true
          },
          "rest": "long"
         },
         {
          "t": "action",
          "activation": "other",
          "uses": "giant-fire"
         }
        ]
       },
       {
        "id": "huegelsturz-huegelriese",
        "label": "Hügelsturz (Hügelriese)",
        "effects": [
         {
          "t": "uses",
          "id": "giant-hill",
          "label": "Riesische Abstammung",
          "count": {
           "pb": true
          },
          "rest": "long"
         },
         {
          "t": "action",
          "activation": "other",
          "uses": "giant-hill"
         }
        ]
       },
       {
        "id": "sturmdonner-sturmriese",
        "label": "Sturmdonner (Sturmriese)",
        "effects": [
         {
          "t": "uses",
          "id": "giant-storm",
          "label": "Riesische Abstammung",
          "count": {
           "pb": true
          },
          "rest": "long"
         },
         {
          "t": "action",
          "activation": "reaction",
          "uses": "giant-storm"
         }
        ]
       },
       {
        "id": "wolkensprung-wolkenriese",
        "label": "Wolkensprung (Wolkenriese)",
        "effects": [
         {
          "t": "uses",
          "id": "giant-cloud",
          "label": "Riesische Abstammung",
          "count": {
           "pb": true
          },
          "rest": "long"
         },
         {
          "t": "action",
          "activation": "bonus",
          "uses": "giant-cloud"
         }
        ]
       }
      ]
     }
    }
   ]
  }
 ],
 "srd-5.2.1:species:halfling#halblingsglueck": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:species:halfling#tapferkeit": [
  {
   "effects": [],
   "choices": []
  }
 ],
 "srd-5.2.1:species:orc#adrenalinrausch": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "adrenaline-rush",
     "label": "Adrenalinrausch",
     "count": {
      "pb": true
     },
     "rest": "short"
    },
    {
     "t": "action",
     "activation": "bonus",
     "uses": "adrenaline-rush"
    },
    {
     "t": "note",
     "text": "Dabei temporäre TP in Höhe des Übungsbonus."
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:species:orc#durchhaltevermoegen": [
  {
   "effects": [],
   "choices": []
  },
  {
   "effects": [
    {
     "t": "uses",
     "id": "relentless-endurance",
     "label": "Durchhaltevermögen",
     "count": 1,
     "rest": "long"
    },
    {
     "t": "action",
     "activation": "other",
     "uses": "relentless-endurance"
    }
   ],
   "choices": []
  }
 ],
 "srd-5.2.1:species:tiefling#unholdisches-erbe": [
  {
   "effects": [],
   "choices": [
    {
     "id": "legacy",
     "label": "Unholdisches Erbe",
     "count": 1,
     "from": {
      "from": "list",
      "options": [
       {
        "id": "abyssisch",
        "label": "Abyssisch",
        "effects": [
         {
          "t": "resist",
          "damage": [
           "poison"
          ]
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:poison-spray",
          "mode": "known"
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:ray-of-sickness",
          "mode": "prepared",
          "level": 3
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:hold-person",
          "mode": "prepared",
          "level": 5
         }
        ],
        "choices": [
         {
          "id": "abyssisch-ability",
          "label": "Zauberattribut",
          "count": 1,
          "from": {
           "from": "list",
           "options": [
            {
             "id": "int",
             "label": "Intelligenz",
             "effects": []
            },
            {
             "id": "wis",
             "label": "Weisheit",
             "effects": []
            },
            {
             "id": "cha",
             "label": "Charisma",
             "effects": []
            }
           ]
          }
         }
        ]
       },
       {
        "id": "chthonisch",
        "label": "Chthonisch",
        "effects": [
         {
          "t": "resist",
          "damage": [
           "necrotic"
          ]
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:chill-touch",
          "mode": "known"
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:false-life",
          "mode": "prepared",
          "level": 3
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:ray-of-enfeeblement",
          "mode": "prepared",
          "level": 5
         }
        ],
        "choices": [
         {
          "id": "chthonisch-ability",
          "label": "Zauberattribut",
          "count": 1,
          "from": {
           "from": "list",
           "options": [
            {
             "id": "int",
             "label": "Intelligenz",
             "effects": []
            },
            {
             "id": "wis",
             "label": "Weisheit",
             "effects": []
            },
            {
             "id": "cha",
             "label": "Charisma",
             "effects": []
            }
           ]
          }
         }
        ]
       },
       {
        "id": "infernalisch",
        "label": "Infernalisch",
        "effects": [
         {
          "t": "resist",
          "damage": [
           "fire"
          ]
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:fire-bolt",
          "mode": "known"
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:hellish-rebuke",
          "mode": "prepared",
          "level": 3
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:darkness",
          "mode": "prepared",
          "level": 5
         }
        ],
        "choices": [
         {
          "id": "infernalisch-ability",
          "label": "Zauberattribut",
          "count": 1,
          "from": {
           "from": "list",
           "options": [
            {
             "id": "int",
             "label": "Intelligenz",
             "effects": []
            },
            {
             "id": "wis",
             "label": "Weisheit",
             "effects": []
            },
            {
             "id": "cha",
             "label": "Charisma",
             "effects": []
            }
           ]
          }
         }
        ]
       }
      ]
     }
    }
   ]
  },
  {
   "effects": [],
   "choices": [
    {
     "id": "legacy",
     "label": "Unholdisches Erbe",
     "count": 1,
     "from": {
      "from": "list",
      "options": [
       {
        "id": "abyssisch",
        "label": "Abyssisch",
        "effects": [
         {
          "t": "resist",
          "damage": [
           "poison"
          ]
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:poison-spray",
          "mode": "known"
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:ray-of-sickness",
          "mode": "prepared",
          "level": 3,
          "uses": "legacy-3"
         },
         {
          "t": "uses",
          "id": "legacy-3",
          "label": "Ohne Zauberplatz (3. Stufe)",
          "count": 1,
          "rest": "long",
          "level": 3
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:hold-person",
          "mode": "prepared",
          "level": 5,
          "uses": "legacy-5"
         },
         {
          "t": "uses",
          "id": "legacy-5",
          "label": "Ohne Zauberplatz (5. Stufe)",
          "count": 1,
          "rest": "long",
          "level": 5
         }
        ],
        "choices": [
         {
          "id": "abyssisch-ability",
          "label": "Zauberattribut",
          "count": 1,
          "from": {
           "from": "list",
           "options": [
            {
             "id": "int",
             "label": "Intelligenz",
             "effects": []
            },
            {
             "id": "wis",
             "label": "Weisheit",
             "effects": []
            },
            {
             "id": "cha",
             "label": "Charisma",
             "effects": []
            }
           ]
          }
         }
        ]
       },
       {
        "id": "chthonisch",
        "label": "Chthonisch",
        "effects": [
         {
          "t": "resist",
          "damage": [
           "necrotic"
          ]
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:chill-touch",
          "mode": "known"
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:false-life",
          "mode": "prepared",
          "level": 3,
          "uses": "legacy-3"
         },
         {
          "t": "uses",
          "id": "legacy-3",
          "label": "Ohne Zauberplatz (3. Stufe)",
          "count": 1,
          "rest": "long",
          "level": 3
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:ray-of-enfeeblement",
          "mode": "prepared",
          "level": 5,
          "uses": "legacy-5"
         },
         {
          "t": "uses",
          "id": "legacy-5",
          "label": "Ohne Zauberplatz (5. Stufe)",
          "count": 1,
          "rest": "long",
          "level": 5
         }
        ],
        "choices": [
         {
          "id": "chthonisch-ability",
          "label": "Zauberattribut",
          "count": 1,
          "from": {
           "from": "list",
           "options": [
            {
             "id": "int",
             "label": "Intelligenz",
             "effects": []
            },
            {
             "id": "wis",
             "label": "Weisheit",
             "effects": []
            },
            {
             "id": "cha",
             "label": "Charisma",
             "effects": []
            }
           ]
          }
         }
        ]
       },
       {
        "id": "infernalisch",
        "label": "Infernalisch",
        "effects": [
         {
          "t": "resist",
          "damage": [
           "fire"
          ]
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:fire-bolt",
          "mode": "known"
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:hellish-rebuke",
          "mode": "prepared",
          "level": 3,
          "uses": "legacy-3"
         },
         {
          "t": "uses",
          "id": "legacy-3",
          "label": "Ohne Zauberplatz (3. Stufe)",
          "count": 1,
          "rest": "long",
          "level": 3
         },
         {
          "t": "spell",
          "spell": "srd-5.2.1:spells:darkness",
          "mode": "prepared",
          "level": 5,
          "uses": "legacy-5"
         },
         {
          "t": "uses",
          "id": "legacy-5",
          "label": "Ohne Zauberplatz (5. Stufe)",
          "count": 1,
          "rest": "long",
          "level": 5
         }
        ],
        "choices": [
         {
          "id": "infernalisch-ability",
          "label": "Zauberattribut",
          "count": 1,
          "from": {
           "from": "list",
           "options": [
            {
             "id": "int",
             "label": "Intelligenz",
             "effects": []
            },
            {
             "id": "wis",
             "label": "Weisheit",
             "effects": []
            },
            {
             "id": "cha",
             "label": "Charisma",
             "effects": []
            }
           ]
          }
         }
        ]
       }
      ]
     }
    }
   ]
  }
 ]
};
