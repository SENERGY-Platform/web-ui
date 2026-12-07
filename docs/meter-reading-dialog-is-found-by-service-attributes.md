# The meter reading dialog is found by service attributes

## Applies when

Making the "Set meter reading" row action appear for a device type, or finding out
why it does not, as of v0.101.0 (2026-12-07). Code:
`src/app/modules/devices/device-instances/shared/meter-reading-setters.ts` and
`dialogs/device-instances-meter-reading-dialog.component.ts`.

**Not this if**: the device type has no request service that can set a value.
Nothing in the web-ui can add that, it has to exist on the device and in the type first.

## What the device type must carry

Detection never looks at the device type's name or id. A request service becomes a
setter when all of this holds:

- It carries exactly one of the attributes `senergy/meter-reading` (sets the reading)
  or `senergy/meter-pulse-factor` (sets pulses per unit). The key is exact, the value
  `true` is compared case-insensitively. A service with both is skipped, it does not
  say what it sets.
- It has one input with a single numeric leaf whose controlling function has a concept.
- An event service of the same type has a leaf whose measuring function belongs to the
  same concept. That leaf is read before and after sending. With several candidates the
  one with the largest aspect overlap wins.

Without the event leaf the service is not offered, so renaming or removing an attribute
or the reported value removes the menu item without any error. The row menu and the
deep link `?set-reading=<device id>` appear as soon as one setter of either kind exists.
Reading setters come first, so the dialog opens on the reading.

## What the dialog does

- One command per click, never retried: a timeout does not say whether the device
  applied the value. The dialog then polls the event leaf to confirm.
- A reading lower than the current one, or a reading without a current value, asks
  for confirmation first.
- A pulse factor is a whole number from 1 to 100000 and always asks for confirmation.
  The device keeps the shown reading when the factor changes, so a reading that was
  wrong because of the old factor stays wrong. After a successful change the dialog
  offers "Set reading" to switch to the reading setter.
