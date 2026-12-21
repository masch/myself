/**
 * Google Apps Script para crear el formulario de alta de oferentes (hasta 3 ofrecimientos).
 *
 * Cómo usarlo:
 * 1. Ir a https://script.google.com y crear un "Nuevo proyecto".
 * 2. Pegar todo este código en Code.gs y guardar.
 * 3. Ejecutar la función `createOfferorOnboardingForm`.
 * 4. Autorizar los permisos cuando Google lo solicite.
 * 5. Ver en "Registro de ejecución" los links de edición y para compartir.
 */
function createOfferorOnboardingForm() {
  var form = FormApp.create("Alta de oferentes — Red de intercambio");
  form.setDescription(
    "Los intercambios se coordinan directamente entre personas: la plataforma hace el match y comparte los contactos. " +
      "No incluye envío ni retiro. Cada unidad de intercambio equivale exactamente a 1 CHAMPA (valor actual: 150.000 ARS).",
  );
  form.setCollectEmail(false);

  // =========================================================================
  // SECCIÓN 1 — Sobre quién ofrece
  // =========================================================================
  form.addSectionHeaderItem().setTitle("Sección 1 — Sobre quién ofrece");

  form
    .addMultipleChoiceItem()
    .setTitle("¿Ofrecés como emprendimiento o como persona?")
    .setChoiceValues(["Emprendimiento", "Persona"])
    .setRequired(true);

  form
    .addTextItem()
    .setTitle("Nombre del emprendimiento (o tu nombre si ofrecés como persona)")
    .setRequired(true);

  form.addTextItem().setTitle("Nombre").setRequired(true);

  form.addTextItem().setTitle("Apellido").setRequired(true);

  form
    .addMultipleChoiceItem()
    .setTitle("Categoría principal")
    .setChoiceValues([
      "Alimentos",
      "Cosmética natural",
      "Textil",
      "Artesanías",
      "Materiales e insumos",
      "Servicios profesionales",
      "Oficios y servicios personales",
      "Otro",
    ])
    .setRequired(true);

  form
    .addTextItem()
    .setTitle("WhatsApp con código de país")
    .setHelpText("Ejemplo: +54 9 11 1234-5678")
    .setRequired(true);

  form
    .addTextItem()
    .setTitle("Email")
    .setValidation(FormApp.createTextValidation().requireTextIsEmail().build())
    .setRequired(false);

  form.addTextItem().setTitle("Dirección").setRequired(true);

  form
    .addListItem()
    .setTitle("Provincia")
    .setChoiceValues([
      "Buenos Aires",
      "Ciudad Autónoma de Buenos Aires",
      "Catamarca",
      "Chaco",
      "Chubut",
      "Córdoba",
      "Corrientes",
      "Entre Ríos",
      "Formosa",
      "Jujuy",
      "La Pampa",
      "La Rioja",
      "Mendoza",
      "Misiones",
      "Neuquén",
      "Río Negro",
      "Salta",
      "San Juan",
      "San Luis",
      "Santa Cruz",
      "Santa Fe",
      "Santiago del Estero",
      "Tierra del Fuego",
      "Tucumán",
    ])
    .setRequired(true);

  form.addTextItem().setTitle("Localidad").setRequired(true);

  form
    .addTextItem()
    .setTitle("Link de Google Maps o coordenadas")
    .setHelpText(
      "Opcional. Ej: -34.6037, -58.3816 o el link compartido de Google Maps",
    )
    .setRequired(false);

  // =========================================================================
  // SECCIÓN 2 — Hasta 3 ofrecimientos (Producto / Servicio / Material)
  // =========================================================================
  var MAX_OFFERINGS = 3;
  var offeringPages = [];
  var continueItems = [];

  for (var i = 1; i <= MAX_OFFERINGS; i++) {
    var prefix = "Ofrecimiento " + i + " — ";
    var commonPage = form
      .addPageBreakItem()
      .setTitle("Sección 2 — " + prefix + "Qué ofrecés");
    offeringPages.push(commonPage);

    var kindItem = form
      .addMultipleChoiceItem()
      .setTitle(prefix + "¿Qué estás ofreciendo?")
      .setRequired(true);

    form
      .addTextItem()
      .setTitle(prefix + "Nombre del producto, servicio o material")
      .setRequired(true);

    form
      .addParagraphTextItem()
      .setTitle(prefix + "Descripción")
      .setRequired(false);

    form
      .addMultipleChoiceItem()
      .setTitle(prefix + "Categoría")
      .setChoiceValues([
        "Alimentos",
        "Cosmética natural",
        "Textil",
        "Artesanías",
        "Materiales e insumos",
        "Servicios profesionales",
        "Oficios y servicios personales",
        "Otro",
      ])
      .setRequired(true);

    form
      .addTextItem()
      .setTitle(prefix + "Link de foto (opcional)")
      .setHelpText("Podés pegar un link a Drive, Instagram o web.")
      .setRequired(false);

    // Producto
    var productPage = form
      .addPageBreakItem()
      .setTitle(prefix + "Detalle del producto (por 1 CHAMPA)");
    form
      .addMultipleChoiceItem()
      .setTitle(prefix + "Tipo de producción")
      .setChoiceValues([
        "Orgánico",
        "Agroecológico",
        "Biodinámico",
        "Vegano",
        "Convencional",
      ])
      .setRequired(true);
    form
      .addMultipleChoiceItem()
      .setTitle(prefix + "Unidad de medida")
      .setChoiceValues(["kg", "litro", "unidad", "otro"])
      .setRequired(true);
    form
      .addTextItem()
      .setTitle(prefix + "Cantidad exacta incluida en 1 CHAMPA")
      .setValidation(
        FormApp.createTextValidation().requireNumberGreaterThan(0).build(),
      )
      .setRequired(true);

    // Material
    var materialPage = form
      .addPageBreakItem()
      .setTitle(prefix + "Detalle del material (por 1 CHAMPA)");
    form
      .addMultipleChoiceItem()
      .setTitle(prefix + "Estado del material")
      .setChoiceValues(["Nuevo", "Usado", "Reacondicionado"])
      .setRequired(true);
    form
      .addMultipleChoiceItem()
      .setTitle(prefix + "Unidad de medida")
      .setChoiceValues(["kg", "litro", "unidad", "metro", "otro"])
      .setRequired(true);
    form
      .addTextItem()
      .setTitle(prefix + "Cantidad exacta incluida en 1 CHAMPA")
      .setValidation(
        FormApp.createTextValidation().requireNumberGreaterThan(0).build(),
      )
      .setRequired(true);

    // Servicio
    var servicePage = form
      .addPageBreakItem()
      .setTitle(prefix + "Detalle del servicio (por 1 CHAMPA)");
    form
      .addMultipleChoiceItem()
      .setTitle(prefix + "Unidad del servicio")
      .setChoiceValues(["Hora", "Sesión", "Jornada", "Servicio completo"])
      .setRequired(true);
    form
      .addTextItem()
      .setTitle(prefix + "Cantidad exacta de unidades incluidas en 1 CHAMPA")
      .setValidation(
        FormApp.createTextValidation().requireNumberGreaterThan(0).build(),
      )
      .setRequired(true);
    form
      .addMultipleChoiceItem()
      .setTitle(prefix + "Modalidad")
      .setChoiceValues(["Presencial", "Remoto", "Ambos"])
      .setRequired(true);

    kindItem.setChoices([
      kindItem.createChoice("Producto", productPage),
      kindItem.createChoice("Servicio", servicePage),
      kindItem.createChoice("Material", materialPage),
    ]);

    if (i < MAX_OFFERINGS) {
      var askMorePage = form
        .addPageBreakItem()
        .setTitle(prefix + "¿Querés cargar otro ofrecimiento?");
      var moreItem = form
        .addMultipleChoiceItem()
        .setTitle("¿Querés agregar otro producto, servicio o material?")
        .setRequired(true);
      continueItems.push(moreItem);

      productPage.setGoToPage(askMorePage);
      materialPage.setGoToPage(askMorePage);
      servicePage.setGoToPage(askMorePage);
    } else {
      productPage.setGoToPage(FormApp.PageNavigationType.SUBMIT);
      materialPage.setGoToPage(FormApp.PageNavigationType.SUBMIT);
      servicePage.setGoToPage(FormApp.PageNavigationType.SUBMIT);
    }
  }

  for (var j = 0; j < continueItems.length; j++) {
    continueItems[j].setChoices([
      continueItems[j].createChoice("Sí, agregar otro", offeringPages[j + 1]),
      continueItems[j].createChoice(
        "No, finalizar y enviar",
        FormApp.PageNavigationType.SUBMIT,
      ),
    ]);
  }

  Logger.log("Formulario creado.");
  Logger.log("Editar: " + form.getEditUrl());
  Logger.log("Responder: " + form.getPublishedUrl());
}
