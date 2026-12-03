/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/tend.json`.
 */
export type Tend = {
  "address": "7NW4YgCrjiG15JzKg27jp4JgVL5WpAatTzZ9QTqFp5r7",
  "metadata": {
    "name": "tend",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "Tokenized social vaults on Solana"
  },
  "instructions": [
    {
      "name": "approveAsset",
      "discriminator": [
        127,
        15,
        21,
        247,
        23,
        22,
        189,
        238
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "mint"
        },
        {
          "name": "priceFeed",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  105,
                  99,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "mint"
              }
            ]
          }
        },
        {
          "name": "approvedAsset",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  115,
                  115,
                  101,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "mint"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "createVault",
      "discriminator": [
        29,
        237,
        247,
        208,
        193,
        82,
        54,
        135
      ],
      "accounts": [
        {
          "name": "creator",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "treasury"
        },
        {
          "name": "vault",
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
                "path": "creator"
              },
              {
                "kind": "arg",
                "path": "vaultId"
              }
            ]
          }
        },
        {
          "name": "shareMint",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  104,
                  97,
                  114,
                  101,
                  115
                ]
              },
              {
                "kind": "account",
                "path": "vault"
              }
            ]
          }
        },
        {
          "name": "creatorShares",
          "writable": true
        },
        {
          "name": "treasuryShares",
          "writable": true
        },
        {
          "name": "usdcMint"
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "token2022Program",
          "address": "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
        },
        {
          "name": "associatedTokenProgram",
          "address": "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "vaultId",
          "type": "u64"
        },
        {
          "name": "weights",
          "type": {
            "array": [
              "u16",
              4
            ]
          }
        }
      ]
    },
    {
      "name": "deposit",
      "discriminator": [
        242,
        35,
        198,
        137,
        82,
        225,
        242,
        182
      ],
      "accounts": [
        {
          "name": "user",
          "docs": [
            "Investor depositing USDC (pays rent if `user_shares` or `user_position` is created)."
          ],
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "docs": [
            "Global platform settings (reads `deposit_fee_bps` and `treasury`)."
          ],
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "vault",
          "docs": [
            "Target vault PDA (holds asset weights and signs share minting)."
          ],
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
                "path": "vault.authority",
                "account": "vault"
              },
              {
                "kind": "account",
                "path": "vault.vaultId",
                "account": "vault"
              }
            ]
          }
        },
        {
          "name": "shareMint",
          "docs": [
            "Vault's Token-2022 share mint (`mut` because minting updates supply)."
          ],
          "writable": true
        },
        {
          "name": "userUsdc",
          "docs": [
            "Investor's SPL USDC account (`dup` allowed if `user == config.treasury`)."
          ],
          "writable": true
        },
        {
          "name": "userShares",
          "docs": [
            "Investor's Token-2022 share ATA, created automatically on first deposit."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "user"
              },
              {
                "kind": "account",
                "path": "token2022Program"
              },
              {
                "kind": "account",
                "path": "shareMint"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "userPosition",
          "docs": [
            "Investor's personal HWM tracking PDA (`OQ-3`: always `init_if_needed`)."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  115,
                  105,
                  116,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "vault"
              },
              {
                "kind": "account",
                "path": "user"
              }
            ]
          }
        },
        {
          "name": "treasuryUsdc",
          "docs": [
            "Treasury's USDC ATA receiving the protocol deposit fee (`REQ-49`)."
          ],
          "writable": true
        },
        {
          "name": "reserve",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  101,
                  115,
                  101,
                  114,
                  118,
                  101
                ]
              }
            ]
          }
        },
        {
          "name": "reserveUsdc",
          "docs": [
            "Reserve's USDC ATA receiving `net_deposit`."
          ],
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "token2022Program",
          "address": "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
        },
        {
          "name": "associatedTokenProgram",
          "address": "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        },
        {
          "name": "minSharesOut",
          "type": "u64"
        }
      ]
    },
    {
      "name": "initializeConfig",
      "discriminator": [
        208,
        127,
        21,
        1,
        194,
        190,
        196,
        70
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true
        },
        {
          "name": "usdcMint"
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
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
          "name": "cooldown",
          "type": "i64"
        },
        {
          "name": "treasury",
          "type": "pubkey"
        },
        {
          "name": "depositFeeBps",
          "type": "u16"
        },
        {
          "name": "performanceFeeBps",
          "type": "u16"
        },
        {
          "name": "treasuryPerfShareBps",
          "type": "u16"
        }
      ]
    },
    {
      "name": "rebalance",
      "discriminator": [
        108,
        158,
        77,
        9,
        210,
        52,
        88,
        62
      ],
      "accounts": [
        {
          "name": "creator",
          "docs": [
            "Vault creator requesting the weight change."
          ],
          "signer": true
        },
        {
          "name": "config",
          "docs": [
            "Global platform settings (reads `cooldown`)."
          ],
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "vault",
          "docs": [
            "Target vault PDA (`mut` because weights and `last_rebalance` are updated)."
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
                "path": "vault.authority",
                "account": "vault"
              },
              {
                "kind": "account",
                "path": "vault.vaultId",
                "account": "vault"
              }
            ]
          }
        },
        {
          "name": "reserve",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  101,
                  115,
                  101,
                  114,
                  118,
                  101
                ]
              }
            ]
          }
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "newWeights",
          "type": {
            "array": [
              "u16",
              4
            ]
          }
        }
      ]
    },
    {
      "name": "redeemCash",
      "discriminator": [
        58,
        207,
        171,
        57,
        139,
        103,
        200,
        20
      ],
      "accounts": [
        {
          "name": "user",
          "docs": [
            "Investor (or creator/treasury) burning shares for USDC."
          ],
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "docs": [
            "Global platform settings (reads performance fee rates and treasury)."
          ],
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "vault",
          "docs": [
            "Target vault PDA (signs token transfers out of the vault and fee share minting)."
          ],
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
                "path": "vault.authority",
                "account": "vault"
              },
              {
                "kind": "account",
                "path": "vault.vaultId",
                "account": "vault"
              }
            ]
          }
        },
        {
          "name": "shareMint",
          "docs": [
            "Vault's Token-2022 share mint (`mut` because burning/minting updates supply)."
          ],
          "writable": true
        },
        {
          "name": "userShares",
          "docs": [
            "User's Token-2022 share ATA (`dup` allowed if user is creator or treasury)."
          ],
          "writable": true
        },
        {
          "name": "userPosition",
          "docs": [
            "User's HWM position PDA (`Option` because creator & treasury are fee-exempt)."
          ],
          "optional": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  115,
                  105,
                  116,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "vault"
              },
              {
                "kind": "account",
                "path": "user"
              }
            ]
          }
        },
        {
          "name": "userUsdc",
          "docs": [
            "User's SPL USDC account receiving the cash payout."
          ],
          "writable": true
        },
        {
          "name": "creatorShares",
          "writable": true
        },
        {
          "name": "treasuryShares",
          "writable": true
        },
        {
          "name": "reserve",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  101,
                  115,
                  101,
                  114,
                  118,
                  101
                ]
              }
            ]
          }
        },
        {
          "name": "reserveUsdc",
          "docs": [
            "Reserve's USDC ATA paying `usdc_out` to the user."
          ],
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "token2022Program",
          "address": "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
        }
      ],
      "args": [
        {
          "name": "shares",
          "type": "u64"
        },
        {
          "name": "minUsdcOut",
          "type": "u64"
        }
      ]
    },
    {
      "name": "redeemTokens",
      "discriminator": [
        246,
        98,
        134,
        41,
        152,
        33,
        120,
        69
      ],
      "accounts": [
        {
          "name": "user",
          "docs": [
            "Investor (or creator/treasury) burning shares for the 4 underlying tokens."
          ],
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "docs": [
            "Global platform settings (reads performance fee rates and treasury)."
          ],
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "vault",
          "docs": [
            "Target vault PDA (signs token transfers out of the vault and fee share minting)."
          ],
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
                "path": "vault.authority",
                "account": "vault"
              },
              {
                "kind": "account",
                "path": "vault.vaultId",
                "account": "vault"
              }
            ]
          }
        },
        {
          "name": "shareMint",
          "docs": [
            "Vault's Token-2022 share mint (`mut` because burning/minting updates supply)."
          ],
          "writable": true
        },
        {
          "name": "userShares",
          "docs": [
            "User's Token-2022 share ATA (`dup` allowed if user is creator or treasury)."
          ],
          "writable": true
        },
        {
          "name": "userPosition",
          "docs": [
            "User's HWM position PDA (`Option` because creator & treasury are fee-exempt)."
          ],
          "optional": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  115,
                  105,
                  116,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "vault"
              },
              {
                "kind": "account",
                "path": "user"
              }
            ]
          }
        },
        {
          "name": "creatorShares",
          "writable": true
        },
        {
          "name": "treasuryShares",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "token2022Program",
          "address": "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
        },
        {
          "name": "associatedTokenProgram",
          "address": "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "shares",
          "type": "u64"
        }
      ]
    },
    {
      "name": "removeAsset",
      "discriminator": [
        139,
        243,
        2,
        142,
        50,
        197,
        54,
        181
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "mint"
        },
        {
          "name": "approvedAsset",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  115,
                  115,
                  101,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "mint"
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "setPrice",
      "discriminator": [
        16,
        19,
        182,
        8,
        149,
        83,
        72,
        181
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "mint"
        },
        {
          "name": "priceFeed",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  105,
                  99,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "mint"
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
          "name": "price",
          "type": "u64"
        }
      ]
    },
    {
      "name": "settlePosition",
      "discriminator": [
        33,
        156,
        74,
        218,
        215,
        42,
        112,
        175
      ],
      "accounts": [
        {
          "name": "caller",
          "docs": [
            "Permissionless caller (keeper, creator, or any wallet)."
          ],
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "docs": [
            "Global platform settings (reads performance fee rates and treasury)."
          ],
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "vault",
          "docs": [
            "Target vault PDA (Permanent Delegate + share mint authority)."
          ],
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
                "path": "vault.authority",
                "account": "vault"
              },
              {
                "kind": "account",
                "path": "vault.vaultId",
                "account": "vault"
              }
            ]
          }
        },
        {
          "name": "shareMint",
          "docs": [
            "Vault's Token-2022 share mint (`mut` because burning/minting touches supply)."
          ],
          "writable": true
        },
        {
          "name": "user"
        },
        {
          "name": "userPosition",
          "docs": [
            "Investor's HWM position PDA (`mut` to update `high_water_mark` and `last_settled_epoch`)."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  115,
                  105,
                  116,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "vault"
              },
              {
                "kind": "account",
                "path": "user"
              }
            ]
          }
        },
        {
          "name": "userShares",
          "docs": [
            "Investor's Token-2022 share ATA (`mut` so Permanent Delegate can burn `fee_shares`)."
          ],
          "writable": true
        },
        {
          "name": "creator"
        },
        {
          "name": "treasury"
        },
        {
          "name": "creatorShares",
          "writable": true
        },
        {
          "name": "treasuryShares",
          "writable": true
        },
        {
          "name": "token2022Program",
          "address": "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
        },
        {
          "name": "associatedTokenProgram",
          "address": "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "updateConfig",
      "discriminator": [
        29,
        158,
        252,
        191,
        10,
        83,
        219,
        99
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "newAdmin",
          "type": {
            "option": "pubkey"
          }
        },
        {
          "name": "newCooldown",
          "type": {
            "option": "i64"
          }
        },
        {
          "name": "newTreasury",
          "type": {
            "option": "pubkey"
          }
        },
        {
          "name": "newDepositFeeBps",
          "type": {
            "option": "u16"
          }
        },
        {
          "name": "newPerformanceFeeBps",
          "type": {
            "option": "u16"
          }
        },
        {
          "name": "newTreasuryPerfShareBps",
          "type": {
            "option": "u16"
          }
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "approvedAsset",
      "discriminator": [
        187,
        133,
        252,
        71,
        239,
        199,
        204,
        13
      ]
    },
    {
      "name": "config",
      "discriminator": [
        155,
        12,
        170,
        224,
        30,
        250,
        204,
        130
      ]
    },
    {
      "name": "mockPrice",
      "discriminator": [
        2,
        6,
        235,
        132,
        88,
        250,
        211,
        139
      ]
    },
    {
      "name": "userPosition",
      "discriminator": [
        251,
        248,
        209,
        245,
        83,
        234,
        17,
        27
      ]
    },
    {
      "name": "vault",
      "discriminator": [
        211,
        8,
        232,
        43,
        2,
        152,
        117,
        119
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "notAdmin",
      "msg": "Only the platform admin can perform this action"
    },
    {
      "code": 6001,
      "name": "invalidFeeConfig",
      "msg": "Fee configuration exceeds allowed maximums"
    },
    {
      "code": 6002,
      "name": "invalidCooldown",
      "msg": "Rebalance cooldown cannot be negative"
    },
    {
      "code": 6003,
      "name": "wrongAssetCount",
      "msg": "Vault must contain exactly 4 assets"
    },
    {
      "code": 6004,
      "name": "duplicateAsset",
      "msg": "Vault cannot contain duplicate assets"
    },
    {
      "code": 6005,
      "name": "assetNotApproved",
      "msg": "Asset is not approved or has been removed"
    },
    {
      "code": 6006,
      "name": "invalidWeights",
      "msg": "Weights must all be non-zero and total 10,000 bps (100%)"
    },
    {
      "code": 6007,
      "name": "invalidPriceFeed",
      "msg": "Price feed does not match the asset's approved price feed"
    },
    {
      "code": 6008,
      "name": "zeroPrice",
      "msg": "Asset price must be greater than zero"
    },
    {
      "code": 6009,
      "name": "insufficientReserve",
      "msg": "Reserve does not have sufficient balance to complete the swap"
    },
    {
      "code": 6010,
      "name": "invalidAssetAccount",
      "msg": "Provided token account does not match the expected derived ATA"
    },
    {
      "code": 6011,
      "name": "invalidTreasuryAccount",
      "msg": "Provided treasury USDC account does not match config.treasury's ATA"
    },
    {
      "code": 6012,
      "name": "zeroAmount",
      "msg": "Amount must be greater than zero"
    },
    {
      "code": 6013,
      "name": "slippageExceeded",
      "msg": "Output is below the specified minimum slippage threshold"
    },
    {
      "code": 6014,
      "name": "zeroShares",
      "msg": "Deposit would mint zero shares"
    },
    {
      "code": 6015,
      "name": "insufficientShares",
      "msg": "User does not hold enough shares for this redemption"
    },
    {
      "code": 6016,
      "name": "missingUserPosition",
      "msg": "UserPosition account is required for non-exempt redemptions"
    },
    {
      "code": 6017,
      "name": "notVaultCreator",
      "msg": "Only the vault creator can rebalance this vault"
    },
    {
      "code": 6018,
      "name": "cooldownActive",
      "msg": "Rebalance cooldown has not elapsed yet"
    },
    {
      "code": 6019,
      "name": "rebalanceValueLoss",
      "msg": "Rebalance would reduce vault value by more than 1%"
    },
    {
      "code": 6020,
      "name": "feeExemptAccount",
      "msg": "Vault creator and platform treasury are exempt from performance fee settlement"
    },
    {
      "code": 6021,
      "name": "epochAlreadySettled",
      "msg": "Position has already been settled for the current Thursday epoch"
    },
    {
      "code": 6022,
      "name": "zeroBalance",
      "msg": "Target user holds zero shares in this vault"
    },
    {
      "code": 6023,
      "name": "mathOverflow",
      "msg": "Arithmetic overflow or underflow"
    }
  ],
  "types": [
    {
      "name": "approvedAsset",
      "docs": [
        "ApprovedAsset is a singular entry proving a specific token mint",
        "is allowed to be used within Tend.",
        "It is a PDA, and there is only one per token mint; it is created",
        "by the admin of the Tend platform.",
        "The admin can deactivate it (active = false) so new vaults can't add it",
        "while existing vaults keep working, and it is read across the program."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "priceFeed",
            "type": "pubkey"
          },
          {
            "name": "decimals",
            "type": "u8"
          },
          {
            "name": "active",
            "type": "bool"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "assetWeight",
      "docs": [
        "AssetWeight pairs a single token mint with its target weight in basis points",
        "(out of 10_000). It is not its own PDA account — it is stored inside Vault.assets."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "weightBps",
            "type": "u16"
          }
        ]
      }
    },
    {
      "name": "config",
      "docs": [
        "Config is the global settings account for the entire platform.",
        "Only one exists for the whole program, it is a PDA.",
        "It is created once by the admin, and it is updated by the admin.",
        "It details who the admin is for access control, the global",
        "rebalance cooldown, the treasury wallet, and the three fee rates",
        "that go into a config."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "cooldown",
            "type": "i64"
          },
          {
            "name": "treasury",
            "type": "pubkey"
          },
          {
            "name": "usdcMint",
            "type": "pubkey"
          },
          {
            "name": "depositFeeBps",
            "type": "u16"
          },
          {
            "name": "performanceFeeBps",
            "type": "u16"
          },
          {
            "name": "treasuryPerfShareBps",
            "type": "u16"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "mockPrice",
      "docs": [
        "MockPrice is a devnet stand-in for a real price oracle like Pyth so",
        "vaults can be valued in USDC.",
        "It is a PDA and there is one per asset mint."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "price",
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
      "name": "userPosition",
      "docs": [
        "UserPosition tracks an individual's personal profit baseline in a specific vault.",
        "It is a PDA and there is one per user per vault.",
        "It is updated whenever the user deposits, read on cash/token redemptions,",
        "and updated on Thursdays when weekly settlements are handled."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "vault",
            "type": "pubkey"
          },
          {
            "name": "user",
            "type": "pubkey"
          },
          {
            "name": "highWaterMark",
            "type": "u64"
          },
          {
            "name": "lastSettledEpoch",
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
      "name": "vault",
      "docs": [
        "Vault is the on-chain state for a single public Creator 4 Vault.",
        "It is a PDA and there is only one per vault.",
        "It also acts as the PDA signer that owns the vault's 4 token accounts,",
        "as well as the mint authority and Token-2022 Permanent Delegate."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "authority",
            "type": "pubkey"
          },
          {
            "name": "depositMint",
            "type": "pubkey"
          },
          {
            "name": "shareMint",
            "type": "pubkey"
          },
          {
            "name": "assets",
            "type": {
              "vec": {
                "defined": {
                  "name": "assetWeight"
                }
              }
            }
          },
          {
            "name": "lastRebalance",
            "type": "i64"
          },
          {
            "name": "vaultId",
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "shareMintBump",
            "type": "u8"
          }
        ]
      }
    }
  ],
  "constants": [
    {
      "name": "assetSeed",
      "docs": [
        "Seeds: `[ASSET_SEED, mint]` — derives an `ApprovedAsset` PDA (one per allowlisted token mint).",
        "Used in: IX-02 (init), IX-09 (deactivate), and read in IX-03, IX-04, IX-05, IX-06, IX-07, IX-11."
      ],
      "type": "bytes",
      "value": "[97, 115, 115, 101, 116]"
    },
    {
      "name": "bpsDenominator",
      "type": "u16",
      "value": "10000"
    },
    {
      "name": "configSeed",
      "docs": [
        "Seeds: `[CONFIG_SEED]` — derives the single global `Config` PDA.",
        "Used in: IX-01 (init), IX-10 (update), and read in IX-02, IX-03, IX-04, IX-05, IX-06, IX-07, IX-08, IX-09, IX-11."
      ],
      "type": "bytes",
      "value": "[99, 111, 110, 102, 105, 103]"
    },
    {
      "name": "epochSeconds",
      "type": "i64",
      "value": "604800"
    },
    {
      "name": "maxAssetDecimals",
      "type": "u8",
      "value": "12"
    },
    {
      "name": "maxCooldown",
      "type": "i64",
      "value": "2592000"
    },
    {
      "name": "maxDepositFeeBps",
      "type": "u16",
      "value": "1000"
    },
    {
      "name": "maxPerformanceFeeBps",
      "type": "u16",
      "value": "5000"
    },
    {
      "name": "maxTreasuryPerfShareBps",
      "type": "u16",
      "value": "10000"
    },
    {
      "name": "positionSeed",
      "docs": [
        "Seeds: `[POSITION_SEED, vault, user]` — derives a `UserPosition` PDA (one per investor per vault).",
        "Used in: IX-04 (init/update HWM), IX-06 & IX-07 (read HWM), IX-11 (update HWM & `last_settled_epoch`)."
      ],
      "type": "bytes",
      "value": "[112, 111, 115, 105, 116, 105, 111, 110]"
    },
    {
      "name": "priceScale",
      "type": "u64",
      "value": "1000000"
    },
    {
      "name": "priceSeed",
      "docs": [
        "Seeds: `[PRICE_SEED, mint]` — derives a devnet `MockPrice` PDA (one per asset mint).",
        "Used in: IX-08 (init/update), IX-02 (recorded as `price_feed`), and read in IX-04, IX-05, IX-06, IX-07, IX-11."
      ],
      "type": "bytes",
      "value": "[112, 114, 105, 99, 101]"
    },
    {
      "name": "rebalanceMaxLossBps",
      "type": "u16",
      "value": "100"
    },
    {
      "name": "reserveSeed",
      "docs": [
        "Seeds: `[RESERVE_SEED]` — derives the data-less `Reserve` PDA that owns the devnet liquidity ATAs and signs swaps.",
        "Used in: IX-04 (sign asset transfers out), IX-05 (sign underweight transfers out), IX-06 (sign USDC payout out)."
      ],
      "type": "bytes",
      "value": "[114, 101, 115, 101, 114, 118, 101]"
    },
    {
      "name": "sharesSeed",
      "docs": [
        "Seeds: `[SHARES_SEED, vault]` — derives a vault's Token-2022 `share_mint` PDA (6 decimals, NonTransferable + PermanentDelegate).",
        "Used in: IX-03 (init), IX-04 (mint), IX-06 & IX-07 (burn/mint fees), IX-11 (Permanent Delegate burn/mint fees)."
      ],
      "type": "bytes",
      "value": "[115, 104, 97, 114, 101, 115]"
    },
    {
      "name": "shareDecimals",
      "type": "u8",
      "value": "6"
    },
    {
      "name": "vaultSeed",
      "docs": [
        "Seeds: `[VAULT_SEED, creator, vault_id.to_le_bytes()]` — derives a `Vault` PDA (also acts as PDA signer).",
        "Used in: IX-03 (init), IX-05 (rebalance/sign), and IX-04, IX-06, IX-07, IX-11 (read/sign mint, burn, transfers)."
      ],
      "type": "bytes",
      "value": "[118, 97, 117, 108, 116]"
    },
    {
      "name": "virtualAssets",
      "type": "u64",
      "value": "1000"
    },
    {
      "name": "virtualShares",
      "type": "u64",
      "value": "1000"
    }
  ]
};
