/* global app, File, Folder, RGBColor */
/**
 * FontMakerHost v3.0 - ExtendScript (ES3 strict) pour Adobe Illustrator
 * Extrait les courbes de Bezier cubiques depuis la selection active
 * et permet de generer des lignes reperes typographiques sur le plan de travail.
 */
var FontMakerHost = (function () {

  function escJson(str) {
    return '"' + String(str).replace(/[\\"\u0000-\u001f]/g, function (ch) {
      if (ch === '\\' || ch === '"') return '\\' + ch;
      if (ch === '\n') return '\\n';
      if (ch === '\r') return '\\r';
      if (ch === '\t') return '\\t';
      var hex = ch.charCodeAt(0).toString(16);
      return '\\u' + ('0000' + hex).slice(-4);
    }) + '"';
  }

  function round3(n) {
    return Math.round(Number(n) * 1000) / 1000;
  }

  function ping() {
    return '{"ok":true,"host":"ILST","version":"3.0"}';
  }

  function extractSinglePath(pathItem) {
    if (pathItem.guides || pathItem.clipping || pathItem.hidden) return null;
    var pts = pathItem.pathPoints;
    if (!pts || pts.length < 2) return null;

    var ptsJson = [];
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

    for (var i = 0; i < pts.length; i++) {
      var p = pts[i];
      var ax = round3(p.anchor[0]);
      var ay = round3(p.anchor[1]);
      var lx = round3(p.leftDirection[0]);
      var ly = round3(p.leftDirection[1]);
      var rx = round3(p.rightDirection[0]);
      var ry = round3(p.rightDirection[1]);

      if (ax < minX) minX = ax;
      if (ax > maxX) maxX = ax;
      if (ay < minY) minY = ay;
      if (ay > maxY) maxY = ay;

      ptsJson.push('[' + ax + ',' + ay + ',' + lx + ',' + ly + ',' + rx + ',' + ry + ']');
    }

    return {
      json: '{"closed":' + (pathItem.closed ? 'true' : 'false') + ',"pts":[' + ptsJson.join(',') + ']}',
      minX: minX,
      minY: minY,
      maxX: maxX,
      maxY: maxY
    };
  }

  function collectPathsRecursive(item, outList, state) {
    if (!item || item.hidden) return;
    var t = item.typename;

    if (t === 'PathItem') {
      var res = extractSinglePath(item);
      if (res) {
        outList.push(res.json);
        if (res.minX < state.minX) state.minX = res.minX;
        if (res.maxX > state.maxX) state.maxX = res.maxX;
        if (res.minY < state.minY) state.minY = res.minY;
        if (res.maxY > state.maxY) state.maxY = res.maxY;
      }
    } else if (t === 'CompoundPathItem') {
      var cpItems = item.pathItems;
      for (var i = 0; i < cpItems.length; i++) {
        collectPathsRecursive(cpItems[i], outList, state);
      }
    } else if (t === 'GroupItem') {
      var gItems = item.pageItems;
      for (var j = 0; j < gItems.length; j++) {
        collectPathsRecursive(gItems[j], outList, state);
      }
    } else if (t === 'TextFrame') {
      state.hasText = true;
    }
  }

  function getSelectionPaths() {
    try {
      if (!app || app.documents.length === 0) {
        return '{"ok":false,"error":"Aucun document ouvert dans Illustrator."}';
      }
      var sel = app.activeDocument.selection;
      if (!sel || sel.length === 0) {
        return '{"ok":false,"error":"Selectionnez d\'abord un trace vectoriel sur votre plan de travail Illustrator."}';
      }

      var itemsJson = [];
      var hasAnyText = false;

      for (var i = 0; i < sel.length; i++) {
        var pathJsons = [];
        var st = {
          minX: Infinity,
          minY: Infinity,
          maxX: -Infinity,
          maxY: -Infinity,
          hasText: false
        };
        collectPathsRecursive(sel[i], pathJsons, st);
        if (st.hasText) hasAnyText = true;

        if (pathJsons.length > 0) {
          var b = sel[i].geometricBounds;
          var left = isFinite(b[0]) ? round3(b[0]) : st.minX;
          var top = isFinite(b[1]) ? round3(b[1]) : st.maxY;
          var right = isFinite(b[2]) ? round3(b[2]) : st.maxX;
          var bottom = isFinite(b[3]) ? round3(b[3]) : st.minY;

          itemsJson.push(
            '{"bounds":[' + left + ',' + top + ',' + right + ',' + bottom + '],' +
            '"paths":[' + pathJsons.join(',') + ']}'
          );
        }
      }

      if (itemsJson.length === 0) {
        if (hasAnyText) {
          return '{"ok":false,"error":"Vectorisez d\'abord votre texte : menu Texte > Vectoriser (Cmd+Maj+O / Ctrl+Maj+O)."}';
        }
        return '{"ok":false,"error":"Aucun trace vectoriel exploitable dans la selection."}';
      }

      return '{"ok":true,"hasTextWarning":' + (hasAnyText ? 'true' : 'false') + ',"items":[' + itemsJson.join(',') + ']}';
    } catch (e) {
      return '{"ok":false,"error":' + escJson('Erreur ExtendScript (ligne ' + e.line + ') : ' + e.message) + '}';
    }
  }

  function createTypoGuides(upm, asc, capH, xH, desc) {
    try {
      if (!app || app.documents.length === 0) {
        return '{"ok":false,"error":"Ouvrez un document dans Illustrator pour creer les reperes."}';
      }
      var doc = app.activeDocument;
      var abIndex = doc.artboards.getActiveArtboardIndex();
      var abRect = doc.artboards[abIndex].artboardRect;
      var abLeft = abRect[0];
      var abTop = abRect[1];
      var abRight = abRect[2];
      var abBottom = abRect[3];

      var abHeight = Math.abs(abTop - abBottom);
      var scale = (abHeight * 0.35) / (Number(upm) || 1000);
      var baseLineY = abBottom + abHeight * 0.35;

      var layerName = 'Reperes_FontMaker';
      var guideLayer = null;
      for (var i = 0; i < doc.layers.length; i++) {
        if (doc.layers[i].name === layerName) {
          guideLayer = doc.layers[i];
          guideLayer.locked = false;
          guideLayer.visible = true;
          break;
        }
      }
      if (!guideLayer) {
        guideLayer = doc.layers.add();
        guideLayer.name = layerName;
      }

      while (guideLayer.pageItems.length > 0) {
        guideLayer.pageItems[0].remove();
      }

      var specs = [
        { label: 'Ascender (' + asc + ')', y: baseLineY + Number(asc) * scale, r: 130, g: 130, b: 130 },
        { label: 'Capitales H (' + capH + ')', y: baseLineY + Number(capH) * scale, r: 38, g: 128, b: 235 },
        { label: 'Hauteur x (' + xH + ')', y: baseLineY + Number(xH) * scale, r: 45, g: 157, b: 120 },
        { label: 'Baseline (0)', y: baseLineY, r: 230, g: 110, b: 50 },
        { label: 'Descender (' + desc + ')', y: baseLineY + Number(desc) * scale, r: 130, g: 130, b: 130 }
      ];

      var x1 = abLeft + 20;
      var x2 = abRight - 20;

      for (var k = 0; k < specs.length; k++) {
        var sp = specs[k];
        var line = guideLayer.pathItems.add();
        line.setEntirePath([[x1, sp.y], [x2, sp.y]]);
        line.filled = false;
        line.stroked = true;
        line.strokeWidth = (sp.label.indexOf('Baseline') === 0) ? 1.2 : 0.75;
        var col = new RGBColor();
        col.red = sp.r;
        col.green = sp.g;
        col.blue = sp.b;
        line.strokeColor = col;

        var tf = guideLayer.textFrames.add();
        tf.contents = sp.label;
        tf.position = [x1 + 4, sp.y + 11];
        tf.textRange.characterAttributes.size = 9;
        tf.textRange.characterAttributes.fillColor = col;
      }

      guideLayer.locked = true;
      return '{"ok":true}';
    } catch (e) {
      return '{"ok":false,"error":' + escJson('Erreur creation reperes : ' + e.message) + '}';
    }
  }

  function chooseSaveOtfPath(suggestedName) {
    try {
      var cleanName = suggestedName || 'MaPolice-Custom.otf';
      if (!/\.otf$/i.test(cleanName)) cleanName += '.otf';
      var defaultFile = new File(Folder.desktop.fsName + '/' + cleanName);
      var chosen = defaultFile.saveDlg('Enregistrer la police OpenType (.otf)');
      if (!chosen) {
        return '{"ok":false,"cancelled":true}';
      }
      var outPath = chosen.fsName;
      if (!/\.otf$/i.test(outPath)) outPath += '.otf';
      return '{"ok":true,"path":' + escJson(outPath) + '}';
    } catch (e) {
      return '{"ok":false,"error":' + escJson('Erreur boite de sauvegarde : ' + e.message) + '}';
    }
  }

  function chooseExportFamilyFolder(rawFolderName) {
    try {
      var safeName = String(rawFolderName || 'Une typo Fontastik !')
        .replace(/[\\\/:*?"<>|\u0000-\u001f]+/g, '-')
        .replace(/[\s.]+$/g, '')
        .replace(/^\s+/g, '');
      if (!safeName) safeName = 'Une typo Fontastik !';

      var promptMsg = 'Choisissez le dossier ou creer le sous-dossier "' + safeName + '"';
      var parentFolder = Folder.desktop.selectDlg
        ? Folder.desktop.selectDlg(promptMsg)
        : Folder.selectDialog(promptMsg);

      if (!parentFolder) {
        return '{"ok":false,"cancelled":true}';
      }

      var subFolder = new Folder(parentFolder.fsName + '/' + safeName);
      if (!subFolder.exists) {
        subFolder.create();
      }

      return '{"ok":true,"parentPath":' + escJson(parentFolder.fsName) + ',"folderPath":' + escJson(subFolder.fsName) + ',"folderName":' + escJson(safeName) + '}';
    } catch (e) {
      return '{"ok":false,"error":' + escJson('Erreur creation dossier : ' + e.message) + '}';
    }
  }

  return {
    ping: ping,
    getSelectionPaths: getSelectionPaths,
    createTypoGuides: createTypoGuides,
    chooseSaveOtfPath: chooseSaveOtfPath,
    chooseExportFamilyFolder: chooseExportFamilyFolder
  };
}());
