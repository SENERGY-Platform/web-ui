# A floorplan value opens its control or its history

## Applies when

Changing what a click on a floorplan marker or on a value in its tooltip does, which control a displayed value gets, or
the dialogs behind it. The code lives in `src/app/widgets/floorplan/`.

**Not this if**: the question is how a marker looks or where it can be hovered
(`floorplan-markers-are-drawn-by-a-plugin.md`), or the replay of the whole map
(`the-floorplan-can-replay-the-last-hours.md`).

## Click

- A value with a control operates it: a switch flips, anything that takes a value opens the control dialog. Its history
  is one button further, in the tooltip and in the dialog.
- Any other measured value opens its history. The history shows the connection over the same period, so a placement
  whose only control is the connection status opens the history too. Only a placement that displays nothing but the
  connection opens the connection history alone.

## A reading is never set through its value

A displayed value gets the controlling function of the same concept and aspect (`impliedControllingCriteria` in
`shared/floorplan.model.ts`). Some devices also take a reading as input: a SONOFF TRVZB can be fed an external
temperature, modelled as Set Temperature on the aspect Reading. Offered next to the measured temperature it looks like
the setpoint.

`feedsReading` therefore drops a control on the aspect Reading. Where the group has one, it also drops the controls of
the same function on any other aspect but Target, and on the device class alone, because such a command reaches the
external input as well. A control selected explicitly in the edit dialog stays.

## Temperatures are stepped

`resolvePlacementInput` gives a temperature without a range minus and plus buttons once its current value is known, and
the number field otherwise. A step is 0.5, or 1 for an integer. The value is sent 800 ms after the last tap, or when
the dialog closes, so a row of taps is one command to a battery-powered device. The target of a thermostat is held to 5
to 30 °C (`controlRange`), since its characteristic is only bounded by absolute zero.

`resolveControlInput` does not know the stepper, because the smart service parameter dialog uses it for its forms.

## The history

`floorplan-value-history-dialog` asks the timescale-wrapper for the device group and criteria of the value
(`shared/floorplan-value-history.ts`):

- Numbers are averaged per bucket, states take the last value of a bucket and are drawn stepped. The bucket follows the
  length of the period, up to an hour every value is shown.
- Marking a period on the chart reads it again with finer buckets instead of enlarging the drawn points.
- A second request reads the newest value before the period. A state holds from there, and an empty period can say when
  the last value came. It is a request of its own, because the wrapper rejects a whole request for one invalid element
  and the values must not depend on this one.

## What guards this

Specs next to the code: `shared/floorplan.model.spec.ts` (which control a value gets, the steps),
`shared/capability-control/capability-control.component.spec.ts` (when a stepped value is sent),
`shared/floorplan-value-history.spec.ts` (buckets, states), the specs of both dialogs and `floorplan.component.spec.ts`
(what a click opens).
