/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/grantmesh.json`.
 */
export type Grantmesh = {
  "address": "AcMjJHQC6GKcKZduwBeCpzMw2xniJkDymshhgrDDEwgx",
  "metadata": {
    "name": "grantmesh",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "GrantMesh: milestone-based grants with dependency-aware USDC distribution on Solana"
  },
  "instructions": [
    {
      "name": "approveMilestone",
      "discriminator": [
        145,
        85,
        92,
        60,
        50,
        130,
        219,
        106
      ],
      "accounts": [
        {
          "name": "approver",
          "signer": true,
          "relations": [
            "grant"
          ]
        },
        {
          "name": "grant",
          "writable": true,
          "relations": [
            "milestone"
          ]
        },
        {
          "name": "milestone",
          "writable": true
        }
      ],
      "args": [
        {
          "name": "note",
          "type": "string"
        }
      ]
    },
    {
      "name": "autoApproveMilestone",
      "discriminator": [
        16,
        41,
        118,
        190,
        11,
        129,
        216,
        219
      ],
      "accounts": [
        {
          "name": "caller",
          "signer": true
        },
        {
          "name": "grant",
          "writable": true,
          "relations": [
            "milestone"
          ]
        },
        {
          "name": "milestone",
          "writable": true
        }
      ],
      "args": []
    },
    {
      "name": "cancelGrant",
      "discriminator": [
        74,
        164,
        77,
        27,
        39,
        176,
        82,
        87
      ],
      "accounts": [
        {
          "name": "authority",
          "signer": true,
          "relations": [
            "grant"
          ]
        },
        {
          "name": "grant",
          "writable": true
        }
      ],
      "args": []
    },
    {
      "name": "createGrant",
      "discriminator": [
        19,
        119,
        176,
        223,
        45,
        142,
        225,
        156
      ],
      "accounts": [
        {
          "name": "authority",
          "writable": true,
          "signer": true
        },
        {
          "name": "grant",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  103,
                  114,
                  97,
                  110,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "authority"
              },
              {
                "kind": "arg",
                "path": "args.grant_id"
              }
            ]
          }
        },
        {
          "name": "mint",
          "docs": [
            "USDC-style mint (6 decimals). Every token account the grant touches",
            "is later checked against this mint."
          ]
        },
        {
          "name": "vault",
          "docs": [
            "PDA token account owned by the grant PDA. Only the program can move",
            "funds out of it."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "grant"
              }
            ]
          }
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "args",
          "type": {
            "defined": {
              "name": "createGrantArgs"
            }
          }
        }
      ]
    },
    {
      "name": "createMilestone",
      "discriminator": [
        239,
        58,
        201,
        28,
        40,
        186,
        173,
        48
      ],
      "accounts": [
        {
          "name": "authority",
          "writable": true,
          "signer": true,
          "relations": [
            "grant"
          ]
        },
        {
          "name": "grant",
          "writable": true
        },
        {
          "name": "milestone",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  105,
                  108,
                  101,
                  115,
                  116,
                  111,
                  110,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "grant"
              },
              {
                "kind": "arg",
                "path": "index"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "index",
          "type": "u16"
        },
        {
          "name": "title",
          "type": "string"
        },
        {
          "name": "description",
          "type": "string"
        },
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    },
    {
      "name": "depositFunds",
      "discriminator": [
        202,
        39,
        52,
        211,
        53,
        20,
        250,
        88
      ],
      "accounts": [
        {
          "name": "authority",
          "signer": true,
          "relations": [
            "grant"
          ]
        },
        {
          "name": "grant",
          "writable": true
        },
        {
          "name": "mint",
          "relations": [
            "grant"
          ]
        },
        {
          "name": "funderToken",
          "writable": true
        },
        {
          "name": "vault",
          "writable": true,
          "relations": [
            "grant"
          ]
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        },
        {
          "name": "expectedNonce",
          "type": "u32"
        }
      ]
    },
    {
      "name": "registerDistribution",
      "discriminator": [
        138,
        52,
        250,
        7,
        106,
        248,
        158,
        167
      ],
      "accounts": [
        {
          "name": "signer",
          "docs": [
            "Funder or funded project. Both may propose the split while in Draft;",
            "the funder commits to the final version when depositing."
          ],
          "writable": true,
          "signer": true
        },
        {
          "name": "grant",
          "writable": true,
          "relations": [
            "milestone"
          ]
        },
        {
          "name": "milestone"
        },
        {
          "name": "distribution",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  100,
                  105,
                  115,
                  116,
                  114,
                  105,
                  98,
                  117,
                  116,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "milestone"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "recipients",
          "type": {
            "vec": {
              "defined": {
                "name": "recipient"
              }
            }
          }
        }
      ]
    },
    {
      "name": "registerProject",
      "discriminator": [
        130,
        150,
        121,
        216,
        183,
        225,
        243,
        192
      ],
      "accounts": [
        {
          "name": "owner",
          "writable": true,
          "signer": true
        },
        {
          "name": "project",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  106,
                  101,
                  99,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "name",
          "type": "string"
        },
        {
          "name": "repoUrl",
          "type": "string"
        },
        {
          "name": "license",
          "type": "string"
        },
        {
          "name": "description",
          "type": "string"
        },
        {
          "name": "fundingGoal",
          "type": "u64"
        }
      ]
    },
    {
      "name": "rejectMilestone",
      "discriminator": [
        243,
        48,
        66,
        165,
        237,
        41,
        116,
        249
      ],
      "accounts": [
        {
          "name": "approver",
          "signer": true,
          "relations": [
            "grant"
          ]
        },
        {
          "name": "grant",
          "writable": true,
          "relations": [
            "milestone"
          ]
        },
        {
          "name": "milestone",
          "writable": true
        }
      ],
      "args": [
        {
          "name": "note",
          "type": "string"
        }
      ]
    },
    {
      "name": "releaseMilestoneFunds",
      "discriminator": [
        44,
        226,
        97,
        240,
        228,
        187,
        163,
        115
      ],
      "accounts": [
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "grant",
          "writable": true,
          "relations": [
            "milestone",
            "distribution"
          ]
        },
        {
          "name": "milestone",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  105,
                  108,
                  101,
                  115,
                  116,
                  111,
                  110,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "grant"
              },
              {
                "kind": "account",
                "path": "milestone.index",
                "account": "milestone"
              }
            ]
          },
          "relations": [
            "distribution"
          ]
        },
        {
          "name": "distribution",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  100,
                  105,
                  115,
                  116,
                  114,
                  105,
                  98,
                  117,
                  116,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "milestone"
              }
            ]
          }
        },
        {
          "name": "record",
          "docs": [
            "One receipt per milestone. `init_if_needed` lets the status check run",
            "first (clear error), and the handler refuses to overwrite a record that",
            "has already been written: a second, independent double-pay guard."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  101,
                  99,
                  111,
                  114,
                  100
                ]
              },
              {
                "kind": "account",
                "path": "milestone"
              }
            ]
          }
        },
        {
          "name": "mint",
          "relations": [
            "grant"
          ]
        },
        {
          "name": "vault",
          "writable": true,
          "relations": [
            "grant"
          ]
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "requestChanges",
      "discriminator": [
        136,
        84,
        241,
        1,
        189,
        89,
        226,
        187
      ],
      "accounts": [
        {
          "name": "approver",
          "signer": true,
          "relations": [
            "grant"
          ]
        },
        {
          "name": "grant",
          "writable": true,
          "relations": [
            "milestone"
          ]
        },
        {
          "name": "milestone",
          "writable": true
        }
      ],
      "args": [
        {
          "name": "note",
          "type": "string"
        }
      ]
    },
    {
      "name": "submitMilestone",
      "discriminator": [
        35,
        96,
        220,
        215,
        102,
        83,
        139,
        52
      ],
      "accounts": [
        {
          "name": "project",
          "signer": true,
          "relations": [
            "grant"
          ]
        },
        {
          "name": "grant",
          "writable": true,
          "relations": [
            "milestone"
          ]
        },
        {
          "name": "milestone",
          "writable": true
        }
      ],
      "args": [
        {
          "name": "evidenceUri",
          "type": "string"
        },
        {
          "name": "evidenceNote",
          "type": "string"
        },
        {
          "name": "evidenceHash",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        }
      ]
    },
    {
      "name": "updateProject",
      "discriminator": [
        2,
        196,
        131,
        92,
        28,
        139,
        179,
        94
      ],
      "accounts": [
        {
          "name": "owner",
          "signer": true,
          "relations": [
            "project"
          ]
        },
        {
          "name": "project",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  106,
                  101,
                  99,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "name",
          "type": "string"
        },
        {
          "name": "repoUrl",
          "type": "string"
        },
        {
          "name": "license",
          "type": "string"
        },
        {
          "name": "description",
          "type": "string"
        },
        {
          "name": "fundingGoal",
          "type": "u64"
        }
      ]
    },
    {
      "name": "withdrawRemainingFunds",
      "discriminator": [
        37,
        75,
        244,
        129,
        60,
        98,
        134,
        150
      ],
      "accounts": [
        {
          "name": "authority",
          "signer": true,
          "relations": [
            "grant"
          ]
        },
        {
          "name": "grant",
          "writable": true
        },
        {
          "name": "mint",
          "relations": [
            "grant"
          ]
        },
        {
          "name": "funderToken",
          "writable": true
        },
        {
          "name": "vault",
          "writable": true,
          "relations": [
            "grant"
          ]
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": []
    }
  ],
  "accounts": [
    {
      "name": "distributionConfig",
      "discriminator": [
        242,
        166,
        35,
        212,
        244,
        125,
        27,
        87
      ]
    },
    {
      "name": "distributionRecord",
      "discriminator": [
        28,
        78,
        148,
        216,
        131,
        101,
        91,
        151
      ]
    },
    {
      "name": "grant",
      "discriminator": [
        161,
        166,
        11,
        205,
        204,
        135,
        205,
        54
      ]
    },
    {
      "name": "milestone",
      "discriminator": [
        38,
        210,
        239,
        177,
        85,
        184,
        10,
        44
      ]
    },
    {
      "name": "projectProfile",
      "discriminator": [
        154,
        208,
        81,
        229,
        211,
        58,
        79,
        232
      ]
    }
  ],
  "events": [
    {
      "name": "milestoneReleased",
      "discriminator": [
        49,
        225,
        91,
        223,
        34,
        165,
        109,
        181
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "textTooLong",
      "msg": "Text field exceeds its maximum length"
    },
    {
      "code": 6001,
      "name": "zeroAmount",
      "msg": "Amount must be greater than zero"
    },
    {
      "code": 6002,
      "name": "grantNotDraft",
      "msg": "Grant is not in the Draft state"
    },
    {
      "code": 6003,
      "name": "grantNotActive",
      "msg": "Grant is not Active"
    },
    {
      "code": 6004,
      "name": "grantClosed",
      "msg": "Grant is already cancelled or completed"
    },
    {
      "code": 6005,
      "name": "distributionLocked",
      "msg": "Distribution is locked once the grant has been funded"
    },
    {
      "code": 6006,
      "name": "tooManyMilestones",
      "msg": "Too many milestones"
    },
    {
      "code": 6007,
      "name": "invalidMilestoneIndex",
      "msg": "Milestone index does not match the next expected index"
    },
    {
      "code": 6008,
      "name": "invalidRecipientCount",
      "msg": "Recipient list must contain between 1 and 8 entries"
    },
    {
      "code": 6009,
      "name": "zeroAllocation",
      "msg": "Each recipient allocation must be greater than zero"
    },
    {
      "code": 6010,
      "name": "invalidAllocationTotal",
      "msg": "Allocations must sum to exactly 10,000 basis points"
    },
    {
      "code": 6011,
      "name": "duplicateRecipient",
      "msg": "Duplicate recipient wallet"
    },
    {
      "code": 6012,
      "name": "projectRecipientMissing",
      "msg": "The funded project wallet must be a recipient with the Project role"
    },
    {
      "code": 6013,
      "name": "distributionMissing",
      "msg": "Every milestone needs a registered distribution before funding"
    },
    {
      "code": 6014,
      "name": "configChanged",
      "msg": "Grant configuration changed since you reviewed it"
    },
    {
      "code": 6015,
      "name": "insufficientFunds",
      "msg": "Deposits do not cover the total milestone allocation"
    },
    {
      "code": 6016,
      "name": "invalidMint",
      "msg": "Token mint does not match the grant mint"
    },
    {
      "code": 6017,
      "name": "invalidTokenAccount",
      "msg": "Token account is not valid for this recipient"
    },
    {
      "code": 6018,
      "name": "invalidMilestoneState",
      "msg": "Milestone is not in a state that allows this action"
    },
    {
      "code": 6019,
      "name": "unauthorized",
      "msg": "Signer is not authorised for this action"
    },
    {
      "code": 6020,
      "name": "recipientMismatch",
      "msg": "Recipient accounts do not match the committed distribution"
    },
    {
      "code": 6021,
      "name": "insufficientVaultBalance",
      "msg": "Vault balance is insufficient for this release"
    },
    {
      "code": 6022,
      "name": "approvedMilestonePending",
      "msg": "An approved milestone is awaiting release"
    },
    {
      "code": 6023,
      "name": "mathOverflow",
      "msg": "Arithmetic overflow"
    },
    {
      "code": 6024,
      "name": "nothingToWithdraw",
      "msg": "Nothing to withdraw"
    },
    {
      "code": 6025,
      "name": "milestoneUnderReview",
      "msg": "A milestone is under review or awaiting resubmission"
    },
    {
      "code": 6026,
      "name": "reviewWindowOpen",
      "msg": "The review window has not elapsed yet"
    },
    {
      "code": 6027,
      "name": "invalidReviewWindow",
      "msg": "Review window must be between 1 second and 90 days"
    }
  ],
  "types": [
    {
      "name": "createGrantArgs",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "grantId",
            "type": "u64"
          },
          {
            "name": "name",
            "type": "string"
          },
          {
            "name": "description",
            "type": "string"
          },
          {
            "name": "repoUrl",
            "type": "string"
          },
          {
            "name": "metadataUri",
            "type": "string"
          },
          {
            "name": "project",
            "type": "pubkey"
          },
          {
            "name": "approver",
            "docs": [
              "Approval authority. `None` means the funder approves."
            ],
            "type": {
              "option": "pubkey"
            }
          },
          {
            "name": "reviewWindowSecs",
            "docs": [
              "Seconds the approver has to review a submission before anyone can",
              "auto-approve it. `None` means 7 days."
            ],
            "type": {
              "option": "i64"
            }
          }
        ]
      }
    },
    {
      "name": "distributionConfig",
      "docs": [
        "Distribution rule for one milestone, committed before the grant is funded."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "grant",
            "type": "pubkey"
          },
          {
            "name": "milestone",
            "type": "pubkey"
          },
          {
            "name": "recipients",
            "type": {
              "vec": {
                "defined": {
                  "name": "recipient"
                }
              }
            }
          },
          {
            "name": "version",
            "type": "u16"
          },
          {
            "name": "registeredBy",
            "type": "pubkey"
          },
          {
            "name": "updatedAt",
            "type": "i64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "distributionRecord",
      "docs": [
        "Immutable receipt of a milestone payout. Its existence also makes a second",
        "payout of the same milestone impossible (the PDA can only be created once)."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "grant",
            "type": "pubkey"
          },
          {
            "name": "milestone",
            "type": "pubkey"
          },
          {
            "name": "milestoneIndex",
            "type": "u16"
          },
          {
            "name": "recipients",
            "type": {
              "vec": "pubkey"
            }
          },
          {
            "name": "amounts",
            "type": {
              "vec": "u64"
            }
          },
          {
            "name": "total",
            "type": "u64"
          },
          {
            "name": "configVersion",
            "type": "u16"
          },
          {
            "name": "executedBy",
            "type": "pubkey"
          },
          {
            "name": "executedAt",
            "type": "i64"
          },
          {
            "name": "slot",
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "grant",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "authority",
            "docs": [
              "Funder. Deposits, configures, cancels and withdraws."
            ],
            "type": "pubkey"
          },
          {
            "name": "approver",
            "docs": [
              "Account allowed to approve or reject milestones (defaults to funder)."
            ],
            "type": "pubkey"
          },
          {
            "name": "project",
            "docs": [
              "Funded project wallet. Submits milestone evidence."
            ],
            "type": "pubkey"
          },
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "vault",
            "type": "pubkey"
          },
          {
            "name": "grantId",
            "type": "u64"
          },
          {
            "name": "name",
            "type": "string"
          },
          {
            "name": "description",
            "type": "string"
          },
          {
            "name": "repoUrl",
            "type": "string"
          },
          {
            "name": "metadataUri",
            "docs": [
              "Optional off-chain metadata reference (Supabase row, IPFS, etc.)."
            ],
            "type": "string"
          },
          {
            "name": "totalDeposited",
            "type": "u64"
          },
          {
            "name": "totalReleased",
            "type": "u64"
          },
          {
            "name": "totalWithdrawn",
            "type": "u64"
          },
          {
            "name": "totalAllocated",
            "docs": [
              "Sum of all milestone amounts."
            ],
            "type": "u64"
          },
          {
            "name": "totalForfeited",
            "docs": [
              "Sum of amounts of milestones that are Rejected (no longer owed)."
            ],
            "type": "u64"
          },
          {
            "name": "status",
            "type": {
              "defined": {
                "name": "grantStatus"
              }
            }
          },
          {
            "name": "milestoneCount",
            "type": "u16"
          },
          {
            "name": "configuredCount",
            "type": "u16"
          },
          {
            "name": "paidCount",
            "type": "u16"
          },
          {
            "name": "rejectedCount",
            "type": "u16"
          },
          {
            "name": "approvedUnpaid",
            "type": "u16"
          },
          {
            "name": "configNonce",
            "docs": [
              "Incremented on every configuration change while in Draft. The funder",
              "passes the nonce they reviewed to `deposit_funds`, so a configuration",
              "change made after review cannot be silently funded."
            ],
            "type": "u32"
          },
          {
            "name": "reviewWindowSecs",
            "docs": [
              "Seconds the approver has to review a submission. After that, anyone",
              "can call `auto_approve_milestone`. The same window applies to the",
              "project after a request for changes (see `resubmit_deadline`)."
            ],
            "type": "i64"
          },
          {
            "name": "submittedCount",
            "docs": [
              "Milestones currently in `Submitted`. Cancellation is blocked while > 0,",
              "so a funder cannot cancel and reclaim money for work awaiting review."
            ],
            "type": "u16"
          },
          {
            "name": "resubmitDeadline",
            "docs": [
              "Latest `request_changes` time + review window. Cancellation is blocked",
              "until then, so requesting changes cannot be used to dodge the",
              "submitted-work guard."
            ],
            "type": "i64"
          },
          {
            "name": "createdAt",
            "type": "i64"
          },
          {
            "name": "activatedAt",
            "type": "i64"
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "vaultBump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "grantStatus",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "draft"
          },
          {
            "name": "active"
          },
          {
            "name": "completed"
          },
          {
            "name": "cancelled"
          }
        ]
      }
    },
    {
      "name": "milestone",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "grant",
            "type": "pubkey"
          },
          {
            "name": "index",
            "type": "u16"
          },
          {
            "name": "title",
            "type": "string"
          },
          {
            "name": "description",
            "type": "string"
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "status",
            "type": {
              "defined": {
                "name": "milestoneStatus"
              }
            }
          },
          {
            "name": "evidenceUri",
            "docs": [
              "Primary evidence link (GitHub PR or release URL)."
            ],
            "type": "string"
          },
          {
            "name": "evidenceNote",
            "docs": [
              "Summary of the completed work, written by the project."
            ],
            "type": "string"
          },
          {
            "name": "evidenceHash",
            "docs": [
              "SHA-256 of the full off-chain evidence document (all links, notes)."
            ],
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "reviewNote",
            "docs": [
              "Reviewer note on approval, rejection or a request for changes."
            ],
            "type": "string"
          },
          {
            "name": "approver",
            "type": "pubkey"
          },
          {
            "name": "submissionCount",
            "type": "u16"
          },
          {
            "name": "submittedAt",
            "type": "i64"
          },
          {
            "name": "reviewedAt",
            "type": "i64"
          },
          {
            "name": "approvedAt",
            "type": "i64"
          },
          {
            "name": "paidAt",
            "type": "i64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "milestoneReleased",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "grant",
            "type": "pubkey"
          },
          {
            "name": "milestone",
            "type": "pubkey"
          },
          {
            "name": "milestoneIndex",
            "type": "u16"
          },
          {
            "name": "total",
            "type": "u64"
          },
          {
            "name": "recipients",
            "type": {
              "vec": "pubkey"
            }
          },
          {
            "name": "amounts",
            "type": {
              "vec": "u64"
            }
          }
        ]
      }
    },
    {
      "name": "milestoneStatus",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "pending"
          },
          {
            "name": "submitted"
          },
          {
            "name": "changesRequested"
          },
          {
            "name": "approved"
          },
          {
            "name": "rejected"
          },
          {
            "name": "paid"
          }
        ]
      }
    },
    {
      "name": "projectProfile",
      "docs": [
        "Open-source project profile. Maintainers create one to become discoverable",
        "as a grant recipient or as an upstream dependency."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "owner",
            "docs": [
              "Maintainer wallet that owns this profile and receives funds."
            ],
            "type": "pubkey"
          },
          {
            "name": "name",
            "type": "string"
          },
          {
            "name": "repoUrl",
            "type": "string"
          },
          {
            "name": "license",
            "type": "string"
          },
          {
            "name": "description",
            "type": "string"
          },
          {
            "name": "fundingGoal",
            "docs": [
              "Funding need, in base units of USDC (6 decimals). Informational."
            ],
            "type": "u64"
          },
          {
            "name": "createdAt",
            "type": "i64"
          },
          {
            "name": "updatedAt",
            "type": "i64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "recipient",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "wallet",
            "type": "pubkey"
          },
          {
            "name": "bps",
            "type": "u16"
          },
          {
            "name": "role",
            "type": {
              "defined": {
                "name": "recipientRole"
              }
            }
          },
          {
            "name": "label",
            "type": "string"
          },
          {
            "name": "repoUrl",
            "type": "string"
          }
        ]
      }
    },
    {
      "name": "recipientRole",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "project"
          },
          {
            "name": "dependency"
          },
          {
            "name": "contributor"
          }
        ]
      }
    }
  ],
  "constants": [
    {
      "name": "distributionSeed",
      "type": "bytes",
      "value": "[100, 105, 115, 116, 114, 105, 98, 117, 116, 105, 111, 110]"
    },
    {
      "name": "grantSeed",
      "type": "bytes",
      "value": "[103, 114, 97, 110, 116]"
    },
    {
      "name": "milestoneSeed",
      "type": "bytes",
      "value": "[109, 105, 108, 101, 115, 116, 111, 110, 101]"
    },
    {
      "name": "projectSeed",
      "type": "bytes",
      "value": "[112, 114, 111, 106, 101, 99, 116]"
    },
    {
      "name": "recordSeed",
      "type": "bytes",
      "value": "[114, 101, 99, 111, 114, 100]"
    },
    {
      "name": "vaultSeed",
      "type": "bytes",
      "value": "[118, 97, 117, 108, 116]"
    }
  ]
};
