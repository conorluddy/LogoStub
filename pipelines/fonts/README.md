# Font maintenance

The development inventory is an offline list of names from the Google font metadata packaged in next@16.2.6. See `packages/catalogue/inventory.LICENSE`. It is a dated snapshot, not an assertion of live coverage. Search results distinguish the 14 bundled families, families lacking coverage and families awaiting review.

Run `python3 pipelines/fonts/pack.py` and `python3 pipelines/fonts/profile.py` with fontTools installed to regenerate the reviewed fixture metadata. Only run these commands against checked local assets. A digest change requires a new asset ID and migration review. Never replace historical bytes.

To stage a candidate inventory with a local google/fonts repository, pin a full commit and supply an exported Developer API response. Omitting --metadata uses GOOGLE_FONTS_API_KEY from the environment. No credentials enter the browser.

```sh
python3 pipelines/fonts/scout.py --root test-results/catalogue --checkout "$FONTS_CHECKOUT" --revision "$REVISION" --metadata "$API_JSON"
python3 pipelines/fonts/scout.py --root test-results/catalogue --activate "$REVIEWED_MANIFEST"
python3 pipelines/fonts/test_scout.py
```

Record the old pointer before activation. Activate that earlier digest to roll back. Review missing families, metadata changes, source blob IDs and licence changes individually. Activation only selects an inventory for the next comparison. It never makes unreviewed downloads eligible for rendering. Scheduled remote runs and public asset hosting are not configured.
