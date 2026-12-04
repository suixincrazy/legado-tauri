# Public Project Content

- README, documentation, audit evidence, commit messages, release notes and release attachments describe product behavior, reproducible public fixtures, build results and compatibility limits only.
- Do not publish personal filesystem paths, account or device identifiers, certificate details, personal library statistics, device settings, private source details, or conversation and troubleshooting history.
- Keep detailed device evidence, backups, credentials and private fixtures outside the repository. Use generic platform names in public validation summaries.
- Before publishing documentation or release attachments, inspect the actual content and preserve the distinction between automated tests, builds and platform acceptance.
- Update release document attachments as well as the main-branch documentation when correcting public descriptions.

# Product And Data Migration

- Develop the new application's behavior and data model on their own terms. Upstream is a reference for requested features and appearance, not a requirement for legacy storage or backup-format equivalence.
- When an existing library must be carried over, convert that data to the new model in a dedicated migration step. Do not add legacy format export, bidirectional restore, or field-for-field compatibility solely to match the original application.
- Validate the new application's own persistence, backup/restore, and user data integrity. Legacy format byte equality is not an acceptance gate.
- Existing compatibility code and historical evidence do not create new parity work. Remove or change existing implementations only as required by an actual product task.

# iOS Compatibility

- Treat iOS compatibility as a required part of every migration. Review the affected WebKit and native paths alongside Android behavior.
- For reader layout changes, run the real reader CSS and pagination regression on WebKit 18, including portrait, landscape, split-width viewports, single/double pages, font and margin changes, progress restoration, and scroll mode. Chromium alone is insufficient.
- Cover both iPhone and iPad. For changed interfaces, check small and typical iPhone widths, portrait/landscape, notched-screen and home-indicator safe areas, keyboard/scroll behavior, and at least 44-point touch targets; also check iPad split widths. Anchor native popovers to their presenting view; keep noninteractive parsing off the visible presentation stack.
- Run affected native behavior on available iPhone and iPad simulators separately. Browser viewport checks do not constitute iPhone native or physical-device acceptance.
- Build changed Swift/native code in iOS CI and test lifecycle, completion, error, cancellation, and shared website data where affected.
- Keep automated WebKit checks, simulator checks, device installation/data checks, and physical-device interaction acceptance distinct. Intermittent device connectivity must not block independent implementation and CI; record pending device checks and resume them when the device is reachable.
