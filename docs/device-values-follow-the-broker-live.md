# Device values follow the broker live

## Applies when

Changing how the device data dialog (`DeviceInstancesServiceDialogComponent`, opened by
`DeviceInstancesDialogService.openDeviceServiceDialog`) gets its current values: the broker
connection, the decoding of an event, the conversion to the base characteristic, or the polling.

**Not this if**: the question is how a value is labelled or which values get a tile; that is
`buildTiles` in the dialog and has nothing to do with where the value came from.

## Two sources, one merge

The dialog loads the last values from timescale-wrapper (`POST /last-values`, through
`ExportDataService.getLastValuesTimescale`) and, where the device publishes at the
senergy-platform-connector, follows its events at the connector's VerneMQ broker over a WebSocket.
Both end in `lastValueArray`, and for each value **the newer time wins**: a slow HTTP answer can
arrive after a live event, and a live event can arrive that Timescale has already stored. Equal
times take the HTTP answer. After every change `rebuildValues` rebuilds tiles and tables, so the
conversion below applies to live values as well. `refreshedAt`, which the relative times count from,
follows the latest message.

## The live path

`DeviceEventsService.watch(ownerId, localId)` (`widgets/shared/device-events.service.ts`) connects to
`environment.deviceEventsMqttUrl` with mqtt.js and subscribes `event/<owner id>/<device local id>/+` at
QoS 0. The broker only lets a user subscribe to that topic of a device they own or may read, and it
drops the session of a client that publishes, so the service has no publish.

- **Login**: username is the user id, password the Keycloak access token without `Bearer `. The username
  is read from the token's `sub`, so it always matches the password. Clean session, MQTT 3.1.1,
  keepalive 30 s because the ingress closes a connection after 60 s of silence.
- **Fresh token on every connect**: the broker drops the session when the token expires, and a login
  with the old token stays refused. `AuthorizationService.getToken()` does not renew; only the HTTP
  interceptor does, and a live dialog sends no requests. The service therefore renews through
  `AUTH_CLIENT.updateToken()` when the token has less than 30 s left, and again shortly before the
  token's `exp` it reconnects on its own (never sooner than 5 s after a connect).
- **Reconnect**: mqtt.js would reconnect with the old password, so `reconnectPeriod` is 0. The service
  waits 0.5 s, doubling to 30 s, and starts over once a subscription succeeded.
- **Hidden tab**: the connection ends when `document.visibilityState` is `hidden` and starts when the
  tab is visible again.
- **No URL**: the Observable never emits. Ids with an MQTT wildcard (`+`, `#`) open no connection.

mqtt.js is loaded with `import('mqtt')` from this one file, so it is a chunk of its own, about 330 kB
minified and 100 kB gzipped, loaded when the first dialog connects. Import it nowhere else.

## The decoder

An event of the platform broker is a JSON object with one key per protocol segment name holding the
raw segment as a string, plus `timestamp_rfc3339nano`. `decodeDeviceEvent`
(`widgets/shared/device-event-decoder.ts`) turns it into the raw value per output path, with the
paths `DeviceTypeService.getValuePathsAndContentVariables` gives, whose first segment is the name of
the output's top-level content variable. It follows `unmarshalMsg` of the platform-connector-lib,
which is what reaches Kafka and Timescale:

- `json`: the segment is parsed and the rest of the path walks into the result. Objects, arrays and
  `null` give no value.
- `plain-text`: the segment is the string. The connector keeps it a string and rejects it for any
  content variable that is not Text, so only a Text output gets a value. The OPTIMISE app casts the
  string to Float, Integer or Boolean; the connector does not, and such a message is never stored.
- `xml` is not decoded: those paths update on the next HTTP load only.
- A missing segment or a parse error gives no value for that output.

The event time is `timestamp_rfc3339nano` with the digits beyond milliseconds cut off (not every
browser parses nanoseconds), else the time of receipt. Timescale times are read the same way, so
the two compare on milliseconds.

## Conversion in the browser

A value is shown in the base characteristic of its function's concept, converted by
`core/converter/converter.ts`, a port of the Go converter: the fixed edges between characteristics
plus the concept's own conversions (`conversions` of the concept,
fetched once with the dialog). The raw value and unit stay in the tooltip. The dialog service builds
the conversions per output path; a conversion exists only where the characteristic differs from the
base characteristic, and the unit is the base characteristic's.

The port matches the Go converter on all 99 conversions the platform's concepts carried on
2026-11-27, and on a generated set of every fixed edge. Two differences are deliberate: timestamps
are formatted in UTC, where Go uses the local zone of its process (the same only while the Go
services run in UTC), and formulas with the regex operators `=~` and `!~` throw instead of being
evaluated; no concept used them on that day. A value whose conversion throws is shown raw.

## Polling is the fallback

Only the senergy-platform-connector publishes at this broker. The platform marks its protocols with the
constraint `senergy_connector_local_id` (on 2026-11-30: `standard-connector`, 3885 of 4044 device
types); the dialog connects only for a device with such a service.

Every 10 s the dialog reloads **only the values** in a visible tab, unless the events cover the
device: the broker has granted the subscription (a SUBACK with QoS 128 counts as refused) and every
service with values uses such a protocol. That leaves polling for devices of other connectors (lorawan,
MOSES, nimbus, mqtt-connector, meter-extractor), for a device with services of both kinds, for an
unreachable broker and for an empty URL. When the subscription stands, the values are read once,
because events arrive only from then on. A tab that becomes visible reloads once at once. A failed
reload keeps the values on screen.

## The key

`deviceEventsMqttUrl` / `DEVICE_EVENTS_MQTT_URL`, default empty, in the two tracked files of
`service-urls-live-in-three-tracked-files.md`. It is no Ladon endpoint, so the permission list needs
no entry. `loadEnv` skips a value that contains `=`: a URL with a query string never arrives.
Without a URL the dialog does not even load the protocols.

## Couplings

- **senergy-platform-connector**: the WebSocket listener of its broker and the token login (user id
  as username, access token as password, subscribe-only on `event/<owner>/<local id>/<service local
  id or +>`). A change of the login or the ACL breaks the live path; the dialog then polls.
- **Event payload**: segment names as keys plus `timestamp_rfc3339nano`. A different shape yields no
  values, silently.
- **platform-connector-lib** (`unmarshalMsg`, `msgvalidation`): the decoder mirrors it.
- **core/converter**: the port of the Go converter; a change on the Go side must be carried over.
