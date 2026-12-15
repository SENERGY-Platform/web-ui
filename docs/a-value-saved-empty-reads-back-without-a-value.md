# A value saved empty reads back without a value

## Applies when

Reading a designer model back from BPMN XML, in the process or the smart-service
designer, and handing what was read to a dialog: after a reload, a restored draft,
an upload, or opening a stored design. Measured with bpmn-js 18.30.1.

It concerns values that moddle keeps as **element content**:

- the text of `camunda:inputParameter` and `camunda:outputParameter`
- the script of a `camunda:script`
- the body of a `bpmn:FormalExpression` (conditions, timer expressions)

**Not this if** the value is an **attribute**: the name and topic of a task,
`senergy:*` attributes, label and default of a `camunda:formField`, the value of a
`camunda:property`, the name of a flow. An attribute saved as `''` reads back as
`''`.

**Not this if** a dialog shows only part of its content and the console shows no
error. The failure below always leaves one (quoted further down), so read the
console first. Missing change detection, the first suspicion for this picture,
was not the cause here.

## What happens

Written with `''`, such a value is saved as an element without content, for
example `<camunda:inputParameter name="process_deployment.devices" />`. moddle
reads that back with `value` (or `body`) `undefined`, not `''`. Before the save,
in the same page, the model still held `''`, so the dialog worked until the next
reload.

A dialog that calls a string method on such a value fails in its template:

```
ERROR TypeError: Cannot read properties of undefined (reading 'trim')
    at _EditSmartServiceTaskDialogComponent.processDevicesProblem
```

Angular stops rendering at the failing binding. The smart-service task dialog then
showed only PreScript and PostScript, the parts below its tab group. The
notification dialog of the process designer failed the same way on an empty
`subject` or `text` of an older connector task.

## Where it is handled

The readers give the dialogs `''` for an element without content, with
`value ?? ''`, before anything else sees the value:

- `readTask` (`typedParameters`) in
  `smart-services/designer/smart-service-properties-provider/smart-service-writers.ts`,
  for text and script parameters
- `readIncident`, `readNotification` and `readProcessIo` in
  `processes/designer/bpmn-js/model/process-writers.ts`

A new reader of element content does the same. Its test saves the model,
imports the XML again and reads after that, as the round-trip tests next to
these readers do. A test that reads right after writing sees the `''` still in
memory and passes either way.

Other readers need nothing:

- the timer dialogs and the script editor already fall back with `||`
- the input and output dialogs only bind the value to a select
- the device task, historic data and the designer helper parse JSON that the
  designer writes itself and that is never empty

## Rejected

A guard in each dialog (`(value || '').trim()`): it fixes the binding that failed
and leaves every other getter and every later dialog open to the same value. The
reader is the one place all of them pass through.
