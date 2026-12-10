# Barter tabs, single card layout and one exchange unit

The trading surface becomes three tabs for a producer, the gondola keeps one card layout, and the
unit of exchange is written from a single constant. Proof of concept: no backward compatibility.

- **Completion & Delivery**: every task below is committed on `feat/barter-tabs-trueques`;
  slices 1 and 2 were each reviewed and approved by the native review lane, and the pending-trade
  badge closes the document.

## Specs

- **S1.** The `barter` tab is renamed to **Feria**. User: «podemo renombrar el tab gondola Feria».
  The gondola stays the name of the product shelf inside the fair.
- **S2.** The trade inbox becomes its own tab labelled **Trueques**, replacing the `InboxEntryRow`
  button inside the gondola header. User: «sería mover el boton de Bandeja de Trueques a un tab»,
  «trueques (el boton de la bandeja de entrada )».
- **S3.** The `settings` tab is renamed to **Perfil**. User: «y setting seria perfil».
- **S4.** The producer's bar is exactly Feria, Trueques, Perfil. User: «el productor debe ver solo
  feria (lo que es gondola), trueques (el boton de la bandeja de entrada ) y setting seria perfil».
- **S5.** The `admin` role also sees Trueques, accepting six tabs against Expo's documented Android
  maximum of five. Decision: «Sí, el admin también ve Trueques».
- **S6.** The "Ver card" selector and the `Ficha` mode are deleted; `Cantidad` is the only layout.
  User: «podemos borrar el selector de ver card y que solo exista la vista Cantidad y borrar modo
  Ficha?».
- **S7.** The `card` URL parameter is deleted outright, with no shim for old links. User: «pero porue
  no borramos el param card de la url?», «descartar compatilidad hacia atras, estamos en POC».
- **S8.** The exchange unit reads **CHAMPA** and its value lives in one place. User: «Hoy en dia el
  tipo de unidad de intercambio es PAP. Que hay quehacer para renombrarlo a: CHAMPA. El valor debe
  quedar centralizado en un solo lugar». Decision: labels only — «etiquetas centralizadas» — the
  `pap*` identifiers keep their names.
- **S9.** The Trueques tab carries a counter of trades pending resolution (received plus sent).
  User: «se puede que en el tab de trueques se muestre el contador de trueques enviados + recibidos?».
  Decision: «Solo pendientes de resolver».

## Tasks

| ID  | Spec               | Route                                                                                                         | Commit      |
| --- | ------------------ | ------------------------------------------------------------------------------------------------------------- | ----------- |
| T1  | S1, S2, S3, S4, S5 | Rename the tabs, move `barter-inbox` into the tab group, delete the inbox entry row                           | `c0231a6`   |
| T2  | S1-S5              | Scope the 11 e2e specs the second mounted tab panel made ambiguous                                            | `c0231a6`   |
| T3  | —                  | Declare `CORS_ALLOWED_ORIGINS` on the staging worker; `make dev-web-staging`; `SPECS` on `make check-e2e-web` | `ed87d55`   |
| T4  | S6, S7             | Delete the card variant, its selector and the `card` URL parameter                                            | this change |
| T5  | S8                 | One `EXCHANGE_UNIT` constant and one balance sentence in `packages/shared`                                    | this change |
| T6  | S9                 | Pending-trade counter, decoupled from the tab bar                                                             | pending     |

## Log

- **L1.** «podemo renombrar el tab gondola Feria y el boton de truees la podriamos mover como un tab
  nuevo donde refleje los trueques que esten pendientesde resolver? sería mover el boton de Bandeja
  de Trueques a un tab»
- **L2.** «pero este tab nuevo solo va ser para producer, porque va a tener 5?»
- **L3.** «el productor debe ver solo feria (lo que es gondola), trueques (el boton de la bandeja de
  entrada ) y setting seria perfil»
- **L4.** «como pueod correr con make con la web local y que apunte al api de staging?» → the staging
  worker refuses every unlisted origin with 403, so `CORS_ALLOWED_ORIGINS` became a staging var (T3).
- **L5.** «podemos borrar el selector de ver card y que solo exista la vista Cantidad y borrar modo
  Ficha?»
- **L6.** «pero porue no borramos el param card de la url?»
- **L7.** «descartar compatilidad hacia atras, estamos en POC»
- **L8.** «Evaluemos otro cambio, Hoy en dia el tipo de unidad de intercambio es PAP. Que hay quehacer
  para renombrarlo a: CHAMPA. El valor debe quedar centralizado en un solo lugar»
- **L9.** «etiquetas centralizadas»
- **L10.** «se puede que en el tab de trueques se muestre el contador de trueques enviados +
  recibidos?»
