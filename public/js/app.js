/**
 * Mandato — scripts d'interface (amélioration progressive, sans dépendance).
 * Toutes les fonctionnalités restent utilisables sans JavaScript ; ce fichier
 * ajoute confort et guidage : assistant pas à pas, validation en direct,
 * accordéon clavier, filtres instantanés, préférences d'accessibilité.
 */
(function () {
  'use strict';

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  /* Capture immédiate de l'événement d'installation PWA sur mobile */
  var deferredInstallPrompt = null;
  var syncInstallUi = null;
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (syncInstallUi) syncInstallUi();
  });
  window.addEventListener('appinstalled', function () {
    deferredInstallPrompt = null;
    if (syncInstallUi) syncInstallUi(true);
  });

  /* ------------------------------------------------------------------
   * 1. PWA, état réseau, bannière d'installation & suppression locale
   * ------------------------------------------------------------------ */
  function initNetworkAndPwa() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(function () { /* ignoré */ });
    }
    var banner = $('[data-network-banner]');
    var text = $('[data-network-text]');
    if (banner && text) {
      var timer = null;
      function show(msg, tone) {
        banner.className = 'network-banner' + (tone ? ' network-banner--' + tone : '');
        text.textContent = msg;
        banner.hidden = false;
      }
      window.addEventListener('offline', function () {
        if (timer) clearTimeout(timer);
        show('Connexion coupée : vos saisies de formulaire restent enregistrées localement.', 'offline');
      });
      window.addEventListener('online', function () {
        show('Connexion rétablie : synchronisation prête.', 'online');
        timer = setTimeout(function () { banner.hidden = true; }, 4000);
      });
      if (!navigator.onLine) {
        show('Hors ligne : vos saisies restent enregistrées localement.', 'offline');
      }
    }

    // Notification d'installation affichée à chaque ouverture sur mobile (hors mode déjà installé)
    var installBanner = $('[data-install-banner]');
    var installHint = $('[data-install-hint]');
    var dismissBtn = $('[data-install-dismiss]');
    var dismissedInPage = false;

    function isStandalone() {
      return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)
        || window.navigator.standalone === true;
    }
    function isIos() {
      return /iPhone|iPad|iPod/i.test(navigator.userAgent || '');
    }
    function isMobileBrowser() {
      return isIos() || /Android|Mobile|Silk/i.test(navigator.userAgent || '')
        || (window.matchMedia && window.matchMedia('(max-width: 900px)').matches);
    }

    syncInstallUi = function (installedNow) {
      var standalone = installedNow || isStandalone();
      $$('[data-install-trigger]').forEach(function (btn) {
        btn.hidden = standalone || !deferredInstallPrompt;
      });
      if (!installBanner) return;
      if (standalone || dismissedInPage) {
        installBanner.hidden = true;
        return;
      }
      if (deferredInstallPrompt || isMobileBrowser()) {
        if (installHint) {
          if (deferredInstallPrompt) {
            installHint.textContent = 'Touchez « Installer » pour ajouter Mandato sur votre écran d\u2019accueil.';
          } else if (isIos()) {
            installHint.textContent = 'Sur iPhone/iPad : touchez Partager (↑) puis « Sur l\u2019écran d\u2019accueil ».';
          } else {
            installHint.textContent = 'Ouvrez le menu ⋮ de votre navigateur puis choisissez « Installer l\u2019application ».';
          }
        }
        installBanner.hidden = false;
      }
    };

    $$('[data-install-trigger]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!deferredInstallPrompt) return;
        deferredInstallPrompt.prompt();
        deferredInstallPrompt.userChoice.then(function (choice) {
          if (choice && choice.outcome === 'accepted') {
            deferredInstallPrompt = null;
            syncInstallUi(true);
          }
        }).catch(function () { /* ignoré */ });
      });
    });

    if (dismissBtn) {
      dismissBtn.addEventListener('click', function () {
        dismissedInPage = true;
        if (installBanner) installBanner.hidden = true;
      });
    }
    syncInstallUi(false);

    // Suppression manuelle complète de l'application hors-ligne et des fichiers mis en cache
    $$('[data-reset-pwa]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var status = $('[data-pwa-reset-status]');
        btn.disabled = true;
        var tasks = [];
        try {
          Object.keys(localStorage).forEach(function (k) {
            if (k.indexOf('mandato') === 0) localStorage.removeItem(k);
          });
          Object.keys(sessionStorage).forEach(function (k) {
            if (k.indexOf('mandato') === 0) sessionStorage.removeItem(k);
          });
        } catch (e) { /* ignoré */ }
        if ('serviceWorker' in navigator) {
          tasks.push(
            navigator.serviceWorker.getRegistrations().then(function (regs) {
              return Promise.all(regs.map(function (reg) {
                var clearMsg = new Promise(function (resolve) {
                  if (!reg.active) { resolve(); return; }
                  var ch = new MessageChannel();
                  var t = setTimeout(resolve, 600);
                  ch.port1.onmessage = function () { clearTimeout(t); resolve(); };
                  try { reg.active.postMessage({ type: 'CLEAR_APP_DATA' }, [ch.port2]); } catch (e) { clearTimeout(t); resolve(); }
                });
                return clearMsg.then(function () { return reg.unregister(); });
              }));
            }).catch(function () { /* ignoré */ }),
          );
        }
        if ('caches' in window) {
          tasks.push(
            caches.keys().then(function (keys) {
              return Promise.all(keys.map(function (k) { return caches.delete(k); }));
            }).catch(function () { /* ignoré */ }),
          );
        }
        Promise.all(tasks).finally(function () {
          btn.disabled = false;
          if (status) {
            status.textContent = 'Fichiers hors-ligne, cache et données locales supprimés. Si l\u2019icône est encore sur l\u2019écran d\u2019accueil, maintenez-la appuyée pour la désinstaller.';
          }
        });
      });
    });
  }

  /* ------------------------------------------------------------------
   * 2. Menu mobile (si présent)
   * ------------------------------------------------------------------ */
  function initNav() {
    var toggle = $('.nav-toggle');
    var nav = $('#menu-principal');
    if (!toggle || !nav) return;
    var mq = window.matchMedia('(min-width: 1180px)');
    function setOpen(open) {
      toggle.setAttribute('aria-expanded', String(open));
      nav.setAttribute('data-collapsed', String(!open));
    }
    function apply() {
      if (mq.matches) { toggle.hidden = true; nav.removeAttribute('data-collapsed'); }
      else { toggle.hidden = false; setOpen(false); }
    }
    toggle.addEventListener('click', function () { setOpen(toggle.getAttribute('aria-expanded') !== 'true'); });
    nav.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !mq.matches) { setOpen(false); toggle.focus(); }
    });
    if (mq.addEventListener) mq.addEventListener('change', apply); else mq.addListener(apply);
    apply();
  }

  /* ------------------------------------------------------------------
   * 3. Focus initial (récapitulatif d'erreurs, messages, confirmation)
   * ------------------------------------------------------------------ */
  function initAutofocus() {
    var el = $('[data-autofocus]');
    if (el) {
      if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
      el.focus({ preventScroll: false });
    }
  }

  /* ------------------------------------------------------------------
   * 4. Accordéon (motif ARIA APG : flèches, Début, Fin)
   * ------------------------------------------------------------------ */
  function initAccordions() {
    $$('[data-accordion]').forEach(function (acc) {
      var triggers = $$('.accordion__trigger', acc);
      triggers.forEach(function (btn, i) {
        var panel = document.getElementById(btn.getAttribute('aria-controls'));
        panel.setAttribute('data-collapsed', 'true');
        btn.addEventListener('click', function () {
          var open = btn.getAttribute('aria-expanded') === 'true';
          btn.setAttribute('aria-expanded', String(!open));
          panel.setAttribute('data-collapsed', String(open));
        });
        btn.addEventListener('keydown', function (e) {
          var target = null;
          if (e.key === 'ArrowDown') target = triggers[(i + 1) % triggers.length];
          else if (e.key === 'ArrowUp') target = triggers[(i - 1 + triggers.length) % triggers.length];
          else if (e.key === 'Home') target = triggers[0];
          else if (e.key === 'End') target = triggers[triggers.length - 1];
          if (target) { e.preventDefault(); target.focus(); }
        });
      });
    });
  }

  /* ------------------------------------------------------------------
   * 5. Recherche + filtrage instantané des services
   * ------------------------------------------------------------------ */
  function initServiceFilter() {
    var group = $('[data-filter-group]');
    var target = $('[data-filter-target]');
    var status = $('[data-filter-status]');
    var search = $('[data-service-search]');
    var empty = $('[data-filter-empty]');
    if (!group || !target) return;
    var activeCat = '';
    var currentLink = $('[data-filter][aria-current="true"]', group);
    if (currentLink) activeCat = currentLink.getAttribute('data-filter') || '';

    function applyFilter() {
      var q = search ? search.value.trim().toLowerCase() : '';
      var count = 0;
      $$('[data-category]', target).forEach(function (card) {
        var catOk = !activeCat || card.getAttribute('data-category') === activeCat;
        var text = card.getAttribute('data-search-text') || '';
        var qOk = !q || text.indexOf(q) !== -1;
        var show = catOk && qOk;
        card.hidden = !show;
        if (show) count += 1;
      });
      if (empty) empty.hidden = count > 0;
      if (status) status.textContent = count + ' service(s) affiché(s)';
    }

    group.addEventListener('click', function (e) {
      var link = e.target.closest('[data-filter]');
      if (!link) return;
      e.preventDefault();
      activeCat = link.getAttribute('data-filter') || '';
      $$('[data-filter]', group).forEach(function (l) {
        if (l === link) l.setAttribute('aria-current', 'true'); else l.removeAttribute('aria-current');
      });
      applyFilter();
      history.replaceState(null, '', link.getAttribute('href'));
    });

    if (search) {
      search.addEventListener('input', applyFilter);
      var searchForm = search.closest('form');
      if (searchForm) {
        searchForm.addEventListener('submit', function (e) {
          e.preventDefault();
          applyFilter();
        });
      }
    }
  }

  /* ------------------------------------------------------------------
   * 6. Validation côté client (miroir des règles serveur)
   * ------------------------------------------------------------------ */
  var EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[a-z]{2,}$/i;
  var PHONE_RE = /^\+?[0-9 .\-()]{8,22}$/;

  function formValue(form, name) {
    var els = form.elements[name];
    if (!els) return '';
    if (els.length !== undefined && !els.tagName) {
      for (var i = 0; i < els.length; i += 1) if (els[i].checked) return els[i].value;
      return '';
    }
    if (els.type === 'checkbox') return els.checked ? els.value : '';
    if (els.type === 'radio') return els.checked ? els.value : '';
    return els.value;
  }

  function conditionMet(form, expr) {
    var parts = expr.split('=');
    return formValue(form, parts[0]) === parts[1];
  }

  function isVisible(el) {
    // Les étapes masquées de l'assistant restent validées ; seuls les blocs conditionnels masqués sont ignorés
    return !el.closest('[hidden]:not(.wizard-panel)');
  }

  /** Retourne le message d'erreur pour un champ, ou une chaîne vide. */
  function fieldError(el, form) {
    if (!isVisible(el) || el.disabled || el.type === 'hidden') return '';
    var v = (el.value || '').trim();
    var requiredWhen = el.getAttribute('data-required-when');
    var required = requiredWhen ? conditionMet(form, requiredWhen) : el.required;
    var label = el.labels && el.labels[0] ? el.labels[0].textContent.replace(/\*|\(obligatoire\)|\(facultatif\)/g, '').trim() : 'Ce champ';

    if (el.type === 'radio') {
      return required && !formValue(form, el.name) ? 'Veuillez faire un choix.' : '';
    }
    if (el.type === 'checkbox') {
      return required && !el.checked ? 'Cette case doit être cochée pour continuer.' : '';
    }
    if (el.type === 'file') {
      var max = Number(el.getAttribute('data-max-files') || 99);
      var maxTotal = 3.8 * 1024 * 1024;
      if (el.files && el.files.length > max) return 'Vous pouvez sélectionner au maximum ' + max + ' fichier(s) ici.';
      var fieldSum = 0;
      if (el.files) {
        for (var i = 0; i < el.files.length; i += 1) {
          fieldSum += el.files[i].size;
          if (!/\.(pdf|jpe?g|png|webp)$/i.test(el.files[i].name)) return 'Le fichier « ' + el.files[i].name + ' » n\u2019est pas au bon format (PDF, JPG, PNG, WEBP).';
        }
      }
      if (fieldSum > maxTotal) return 'Le volume total de ces fichiers (' + humanSize(fieldSum) + ') dépasse la limite d\u2019envoi de 3,8 Mo. Compressez vos PDF ou utilisez la collecte à domicile.';
      if (form) {
        var totalAll = $$('input[type="file"]', form).reduce(function (sum, inp) {
          if (!isVisible(inp) || !inp.files) return sum;
          for (var j = 0; j < inp.files.length; j += 1) sum += inp.files[j].size;
          return sum;
        }, 0);
        if (totalAll > maxTotal) return 'L\u2019ensemble des fichiers sélectionnés (' + humanSize(totalAll) + ') dépasse 3,8 Mo par envoi. Retirez un fichier ou choisissez la collecte physique.';
      }
      return required && (!el.files || !el.files.length) ? 'Sélectionnez un fichier.' : '';
    }
    if (!v) return required ? 'Indiquez : ' + label.toLowerCase() + '.' : '';
    var minlength = Number(el.getAttribute('minlength') || 0);
    if (minlength && v.length < minlength) return label + ' : ' + minlength + ' caractères minimum.';
    if (el.type === 'email' && !EMAIL_RE.test(v)) return 'Adresse e-mail invalide (ex. : nom@exemple.com).';
    if (el.hasAttribute('data-phone') && (!PHONE_RE.test(v) || v.replace(/\D/g, '').length < 8)) return 'Numéro invalide : 8 chiffres minimum (ex. : +221 77 123 45 67).';
    var pattern = el.getAttribute('pattern');
    if (pattern && !(new RegExp('^(?:' + pattern + ')$', 'i')).test(v)) return el.getAttribute('data-pattern-message') || 'Format invalide.';
    if (el.hasAttribute('data-match')) {
      var other = form.elements[el.getAttribute('data-match')];
      if (other && other.value !== el.value) return 'Les deux mots de passe ne correspondent pas.';
    }
    if (el.type === 'date') {
      if (el.min && v < el.min) return 'Choisissez une date à partir du ' + frDate(el.min) + '.';
      if (el.max && v > el.max) return 'Choisissez une date avant le ' + frDate(el.max) + '.';
      if (el.hasAttribute('data-no-sunday') && new Date(v + 'T12:00:00Z').getUTCDay() === 0) return 'Pas de collecte le dimanche : choisissez un autre jour.';
    }
    return '';
  }

  function frDate(iso) {
    try { return new Date(iso + 'T12:00:00Z').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }); } catch (e) { return iso; }
  }

  /** Affiche ou efface l'erreur d'un champ (texte + aria-invalid + style). */
  function showError(el, message) {
    var container = el.closest('[data-field]');
    var id = container && container.tagName === 'FIELDSET' ? container.id : el.id;
    var errEl = document.getElementById(id + '-error') || (container && container.id ? document.getElementById(container.id + '-error') : null);
    if (el.type === 'radio') {
      $$('input[name="' + el.name + '"]', el.form).forEach(function (r) { if (message) r.setAttribute('aria-invalid', 'true'); else r.removeAttribute('aria-invalid'); });
    } else if (message) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid');
    if (container) container.classList.toggle('field--error', !!message);
    if (errEl) {
      var span = errEl.querySelector('span:last-child') || errEl;
      span.textContent = message ? 'Erreur : ' + message : '';
      errEl.hidden = !message;
    }
  }

  /** Valide les champs d'une zone ; retourne la liste des champs invalides. */
  function validateScope(scope, form) {
    var invalid = [];
    var seenRadio = {};
    $$('input, select, textarea', scope).forEach(function (el) {
      if (el.name === '_csrf' || el.name === 'website') return;
      if (el.type === 'radio') { if (seenRadio[el.name]) return; seenRadio[el.name] = true; }
      var msg = fieldError(el, form);
      showError(el, msg);
      if (msg) invalid.push(el);
    });
    return invalid;
  }

  function liveValidation(form) {
    form.addEventListener('focusout', function (e) {
      var el = e.target;
      if (!el.name || el.type === 'radio' || el.type === 'checkbox') return;
      // On ne signale une erreur qu'après une première saisie, pour ne pas gêner
      if (el.value || el.getAttribute('aria-invalid') === 'true') showError(el, fieldError(el, form));
    });
    form.addEventListener('change', function (e) {
      var el = e.target;
      if (el.getAttribute('aria-invalid') === 'true' || el.type === 'radio' || el.type === 'checkbox') {
        if (el.closest('.field--error') || el.getAttribute('aria-invalid') === 'true') showError(el, fieldError(el, form));
      }
    });
  }

  function initSimpleForms() {
    $$('form[data-validate]').forEach(function (form) {
      liveValidation(form);
      form.addEventListener('submit', function (e) {
        var invalid = validateScope(form, form);
        if (invalid.length) { e.preventDefault(); invalid[0].focus(); }
      });
    });
  }

  /* ------------------------------------------------------------------
   * 7. Affichage conditionnel (data-show-when="champ=valeur")
   * ------------------------------------------------------------------ */
  function initConditionals(form) {
    var blocks = $$('[data-show-when]', form);
    if (!blocks.length) return;
    function update() {
      blocks.forEach(function (b) { b.hidden = !conditionMet(form, b.getAttribute('data-show-when')); });
    }
    form.addEventListener('change', update);
    update();
  }

  /* ------------------------------------------------------------------
   * 8. Aperçu du service choisi + checklist dynamique à l'étape 3
   * ------------------------------------------------------------------ */
  function initServicePreview(form) {
    var select = $('[data-service-select]', form);
    var preview = $('[data-service-preview]', form);
    var checklistBox = $('[data-required-checklist]', form);
    var checklistList = $('[data-required-checklist-list]', form);
    if (!select || !preview) return;
    function el(tag, text, cls) { var n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; return n; }
    function render() {
      preview.textContent = '';
      if (checklistList) checklistList.textContent = '';
      var opt = select.options[select.selectedIndex];
      if (!opt || !opt.value) {
        if (checklistBox) checklistBox.hidden = true;
        return;
      }
      var dl = el('dl', null, 'price');
      [['Honoraires Mandato', opt.dataset.fee], ['Supplément Express', '+ ' + opt.dataset.express],
        ['Déplacement / collecte (si à domicile)', opt.dataset.travel],
        ['Frais administratifs estimés (timbres, débours)', opt.dataset.adminFees],
        ['Délai standard', opt.dataset.delay], ['Délai Express', opt.dataset.delayExpress]].forEach(function (row) {
        if (!row[1] || row[1] === '+ ') return;
        var d = el('div', null, 'price__row'); d.appendChild(el('dt', row[0])); d.appendChild(el('dd', row[1])); dl.appendChild(d);
      });
      preview.appendChild(dl);
      if (opt.dataset.adminFeesNote) {
        preview.appendChild(el('p', opt.dataset.adminFeesNote, 'small muted'));
      }
      preview.appendChild(el('p', 'Pièces généralement requises :', 'label'));
      var docs = (opt.dataset.docs || '').split('|').filter(Boolean);
      var ul = el('ul');
      docs.forEach(function (d) { ul.appendChild(el('li', d)); });
      preview.appendChild(ul);
      if (checklistBox && checklistList) {
        docs.forEach(function (d) { checklistList.appendChild(el('li', d)); });
        checklistBox.hidden = docs.length === 0;
      }
    }
    select.addEventListener('change', render);
    render();
  }

  /* ------------------------------------------------------------------
   * 9. Liste des fichiers sélectionnés & compression photo mobile
   * ------------------------------------------------------------------ */
  function humanSize(b) { return b < 1024 * 1024 ? Math.round(b / 1024) + ' Ko' : (b / 1048576).toFixed(1).replace('.', ',') + ' Mo'; }

  function compressImageFile(file) {
    if (!file || !/^image\/(jpeg|jpg|png|webp|heic|heif)$/i.test(file.type || '')) return Promise.resolve(file);
    if (file.size <= 550 * 1024 && /\.(jpe?g|png|webp)$/i.test(file.name)) return Promise.resolve(file);
    return new Promise(function (resolve) {
      var img = new Image();
      var objectUrl = URL.createObjectURL(file);
      img.onload = function () {
        URL.revokeObjectURL(objectUrl);
        try {
          var maxDim = 1600;
          var w = img.naturalWidth || img.width;
          var h = img.naturalHeight || img.height;
          if (!w || !h) { resolve(file); return; }
          var ratio = Math.min(1, maxDim / Math.max(w, h));
          var cw = Math.max(1, Math.round(w * ratio));
          var ch = Math.max(1, Math.round(h * ratio));
          var canvas = document.createElement('canvas');
          canvas.width = cw;
          canvas.height = ch;
          var ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, cw, ch);
          ctx.drawImage(img, 0, 0, cw, ch);
          canvas.toBlob(function (blob) {
            if (!blob || (blob.size >= file.size && /\.(jpe?g|png|webp)$/i.test(file.name))) {
              resolve(file);
              return;
            }
            var jpgName = (file.name || 'photo').replace(/\.[^.]+$/, '') + '.jpg';
            try {
              resolve(new File([blob], jpgName, { type: 'image/jpeg', lastModified: Date.now() }));
            } catch (err) {
              resolve(file);
            }
          }, 'image/jpeg', 0.82);
        } catch (err) {
          resolve(file);
        }
      };
      img.onerror = function () {
        URL.revokeObjectURL(objectUrl);
        resolve(file);
      };
      img.src = objectUrl;
    });
  }

  function renderFileInputState(input, list) {
    if (!list) return;
    list.textContent = '';
    var err = fieldError(input, input.form);
    showError(input, err);
    Array.prototype.forEach.call(input.files, function (f) {
      var li = document.createElement('li');
      var bad = f.size > 3.8 * 1024 * 1024 || !/\.(pdf|jpe?g|png|webp)$/i.test(f.name);
      li.className = bad ? 'is-error' : '';
      li.textContent = (bad ? '✗ ' : '✓ ') + f.name + ' (' + humanSize(f.size) + ')' + (bad ? ' — non accepté' : ' — prêt à être envoyé');
      list.appendChild(li);
    });
  }

  function initFileInputs() {
    $$('[data-file-input]').forEach(function (input) {
      var list = input.parentElement.querySelector('[data-file-list]');
      input.addEventListener('change', function () {
        var rawFiles = Array.prototype.slice.call(input.files || []);
        if (!rawFiles.length) {
          renderFileInputState(input, list);
          return;
        }
        var form = input.form;
        if (list) {
          list.textContent = '';
          var waitLi = document.createElement('li');
          waitLi.textContent = 'Optimisation des fichiers en cours…';
          list.appendChild(waitLi);
        }
        if (form) form.dataset.optimizing = String((Number(form.dataset.optimizing || 0)) + 1);
        Promise.all(rawFiles.map(compressImageFile)).then(function (optimized) {
          if (typeof DataTransfer !== 'undefined') {
            var dt = new DataTransfer();
            optimized.forEach(function (f) { dt.items.add(f); });
            input.files = dt.files;
          }
        }).finally(function () {
          if (form) {
            var left = Math.max(0, Number(form.dataset.optimizing || 1) - 1);
            if (left === 0) delete form.dataset.optimizing;
            else form.dataset.optimizing = String(left);
          }
          renderFileInputState(input, list);
          if (form) {
            $$('[data-file-input]', form).forEach(function (other) {
              if (other !== input && other.files && other.files.length) showError(other, fieldError(other, form));
            });
          }
        });
      });
    });
  }

  /* ------------------------------------------------------------------
   * 10. Assistant multi-étapes
   * ------------------------------------------------------------------ */
  function initWizard() {
    var form = $('[data-wizard]');
    if (!form) return;
    var panels = $$('.wizard-panel', form);
    var indicators = $$('[data-step-indicator]', form);
    var live = $('[data-wizard-live]', form);
    var titles = ['Bénéficiaire', 'Service', 'Pièces', 'Coordonnées'];
    var current = Number(form.getAttribute('data-initial-step') || 1);

    // Brouillon local (reprise de saisie en cas de coupure réseau)
    var draftKey = form.getAttribute('data-draft-key');
    var draftBanner = $('[data-draft-banner]', form);
    var draftClear = $('[data-draft-clear]', form);
    var SKIP_DRAFT = { _csrf: 1, website: 1, password: 1, password_confirm: 1, consent: 1 };
    function saveDraft() {
      if (!draftKey) return;
      var payload = {};
      Array.prototype.forEach.call(form.elements, function (el) {
        if (!el.name || SKIP_DRAFT[el.name] || el.type === 'file' || el.type === 'submit' || el.type === 'button') return;
        if (el.type === 'radio') { if (el.checked) payload[el.name] = el.value; }
        else if (el.type === 'checkbox') payload[el.name] = el.checked;
        else if (el.value) payload[el.name] = el.value;
      });
      try { localStorage.setItem(draftKey, JSON.stringify(payload)); } catch (e) { /* ignoré */ }
    }
    function restoreDraft() {
      if (!draftKey || $('.error-summary', form)) return;
      try {
        var rawDraft = localStorage.getItem(draftKey);
        if (!rawDraft) return;
        var data = JSON.parse(rawDraft);
        var restored = false;
        Object.keys(data).forEach(function (k) {
          if (k === 'service_id' && form.elements.service_id && form.elements.service_id.value) return;
          var els = form.elements[k];
          if (!els) return;
          if (els.length !== undefined && !els.tagName) {
            Array.prototype.forEach.call(els, function (r) { r.checked = (r.value === data[k]); });
            restored = true;
          } else if (els.type === 'checkbox') {
            els.checked = !!data[k];
            restored = true;
          } else if (!els.value && data[k]) {
            els.value = data[k];
            restored = true;
          }
        });
        if (restored && draftBanner) draftBanner.hidden = false;
      } catch (e) { /* ignoré */ }
    }
    if (draftKey) {
      restoreDraft();
      form.addEventListener('input', saveDraft);
      form.addEventListener('change', saveDraft);
      if (draftClear) {
        draftClear.addEventListener('click', function () {
          try { localStorage.removeItem(draftKey); } catch (e) { /* ignoré */ }
          form.reset();
          if (draftBanner) draftBanner.hidden = true;
          form.dispatchEvent(new Event('change'));
          show(1, true);
        });
      }
    }

    initConditionals(form);
    initServicePreview(form);
    liveValidation(form);

    $('[data-wizard-steps]', form).hidden = false;
    $$('[data-wizard-nav], [data-prev]', form).forEach(function (n) { n.hidden = false; });

    // Collecte à domicile cochée à l'étape 1 -> présélection de la collecte à l'étape 3
    var homeBox = form.elements.needs_home_collection;
    if (homeBox) {
      homeBox.addEventListener('change', function () {
        var mode = $$('input[name="delivery_mode"]', form);
        mode.forEach(function (r) { r.checked = r.value === (homeBox.checked ? 'COLLECTE' : 'UPLOAD'); });
        form.dispatchEvent(new Event('change'));
      });
    }

    function show(step, focus) {
      current = step;
      panels.forEach(function (p) { p.hidden = Number(p.getAttribute('data-step')) !== step; });
      indicators.forEach(function (li) {
        var n = Number(li.getAttribute('data-step-indicator'));
        var state = n < step ? 'done' : n === step ? 'current' : 'todo';
        li.setAttribute('data-state', state);
        if (state === 'current') li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
        $('[data-step-state]', li).textContent = state === 'done' ? ' (terminée)' : state === 'current' ? ' (étape en cours)' : ' (à venir)';
      });
      if (step === 4) buildRecap();
      if (focus) {
        var h = $('#step-' + step + '-title', form);
        if (h) { h.focus(); h.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
        live.textContent = 'Étape ' + step + ' sur 4 : ' + titles[step - 1];
      }
    }

    function validateStep(step) {
      var panel = panels[step - 1];
      var invalid = validateScope(panel, form);
      if (invalid.length) {
        live.textContent = invalid.length === 1 ? 'Un champ est à corriger.' : invalid.length + ' champs sont à corriger.';
        invalid[0].focus();
        return false;
      }
      return true;
    }

    form.addEventListener('click', function (e) {
      if (e.target.closest('[data-next]')) { if (validateStep(current)) show(current + 1, true); }
      else if (e.target.closest('[data-prev]')) show(current - 1, true);
      else if (e.target.closest('[data-goto]')) { e.preventDefault(); show(Number(e.target.closest('[data-goto]').getAttribute('data-goto')), true); }
    });

    form.addEventListener('submit', function (e) {
      if (form.dataset.optimizing) {
        e.preventDefault();
        live.textContent = 'Optimisation des photos en cours, patientez une seconde avant d\u2019envoyer.';
        return;
      }
      for (var s = 1; s <= 4; s += 1) {
        var invalid = validateScope(panels[s - 1], form);
        if (invalid.length) {
          e.preventDefault();
          show(s, false);
          live.textContent = 'Le formulaire contient des erreurs à l\u2019étape ' + s + '.';
          invalid[0].focus();
          return;
        }
      }
      var btn = form.querySelector('button[type="submit"]');
      btn.disabled = true;
      btn.textContent = 'Envoi sécurisé en cours…';
    });

    /** Récapitulatif construit avec textContent (aucune injection HTML possible). */
    function buildRecap() {
      var box = $('[data-recap]', form);
      if (!box) return;
      var text = function (name) { var el = form.elements[name]; return el && el.value ? el.value.trim() : ''; };
      var labelOf = function (name) {
        var r = form.querySelector('input[name="' + name + '"]:checked');
        return r ? r.parentElement.querySelector('strong').textContent : '';
      };
      var sel = form.elements.service_id;
      var serviceLabel = sel && sel.selectedIndex > 0 ? sel.options[sel.selectedIndex].textContent : '';
      var files = $$('input[type="file"]', form).reduce(function (n, i) { return n + (i.files ? i.files.length : 0); }, 0);
      var access = ['needs_reduced_mobility', 'needs_home_collection', 'prefers_phone_call'].filter(function (n) { return form.elements[n] && form.elements[n].checked; })
        .map(function (n) { return form.elements[n].labels[0].textContent.trim(); });
      var mode = formValue(form, 'delivery_mode');
      var slot = form.elements.collection_slot;
      var rows = [
        ['Bénéficiaire', formValue(form, 'beneficiary_type') === 'PROCHE' ? text('beneficiary_name') + ' (' + text('beneficiary_relation') + ')' : 'Moi-même', 1],
        ['Accessibilité', access.length ? access.join(' ; ') : 'Aucun besoin particulier', 1],
        ['Service', serviceLabel || '—', 2],
        ['Administration', text('target_administration') || '—', 2],
        ['Urgence', labelOf('urgency'), 2],
        ['Description', text('description') || '—', 2],
        ['Remise des pièces', mode === 'COLLECTE'
          ? 'Collecte le ' + (text('collection_date') ? frDate(text('collection_date')) : '—') + ', ' + (slot && slot.selectedIndex > 0 ? slot.options[slot.selectedIndex].textContent : '—') + ' — ' + text('collection_address')
          : files + ' fichier(s) à téléverser', 3],
      ];
      box.textContent = '';
      var dl = document.createElement('dl');
      rows.forEach(function (r) {
        var d = document.createElement('div');
        var dt = document.createElement('dt'); dt.textContent = r[0];
        var dd = document.createElement('dd'); dd.textContent = r[1] + ' ';
        var a = document.createElement('a'); a.href = '#step-' + r[2] + '-title'; a.setAttribute('data-goto', String(r[2]));
        a.textContent = 'Modifier'; var sr = document.createElement('span'); sr.className = 'sr-only'; sr.textContent = ' : ' + r[0].toLowerCase(); a.appendChild(sr);
        dd.appendChild(a);
        d.appendChild(dt); d.appendChild(dd); dl.appendChild(d);
      });
      box.appendChild(dl);
    }

    show(current, false);
  }

  /* ------------------------------------------------------------------
   * 11. Petits utilitaires : copier, confirmation, afficher le mot de passe
   * ------------------------------------------------------------------ */
  function initUtilities() {
    $$('[data-copy]').forEach(function (btn) {
      if (!navigator.clipboard) return;
      btn.hidden = false;
      btn.addEventListener('click', function () {
        navigator.clipboard.writeText(btn.getAttribute('data-copy')).then(function () {
          btn.textContent = 'Code copié ✓';
        });
      });
    });
    $$('form[data-confirm]').forEach(function (form) {
      form.addEventListener('submit', function (e) {
        if (!window.confirm(form.getAttribute('data-confirm'))) e.preventDefault();
      });
    });
    $$('[data-toggle-password]').forEach(function (btn) {
      var input = document.getElementById(btn.getAttribute('data-toggle-password'));
      if (!input) return;
      btn.hidden = false;
      btn.addEventListener('click', function () {
        var show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        btn.setAttribute('aria-pressed', String(show));
        var label = show ? 'Masquer le mot de passe' : 'Afficher le mot de passe';
        btn.setAttribute('aria-label', label);
        btn.setAttribute('title', label);
        var iconShow = btn.querySelector('[data-pwd-icon-show]');
        var iconHide = btn.querySelector('[data-pwd-icon-hide]');
        if (iconShow && iconHide) {
          iconShow.hidden = show;
          iconHide.hidden = !show;
        } else {
          btn.textContent = label;
        }
      });
    });
    // Nettoyage du brouillon après confirmation de demande
    $$('[data-clear-draft]').forEach(function (el) {
      try { localStorage.removeItem(el.getAttribute('data-clear-draft')); } catch (e) { /* ignoré */ }
    });
    // Mise en valeur de la section ciblée par une ancre (#coffre-fort, #mandat…)
    if (location.hash) {
      var target = document.getElementById(location.hash.slice(1));
      if (target && target.hasAttribute('tabindex') && !$('[data-autofocus]')) target.focus();
    }
  }

  /* ------------------------------------------------------------------
   * 12. Notifications mobiles (badge, toast temps réel & PWA native)
   * ------------------------------------------------------------------ */
  function initMobileNotifications() {
    var authed = document.body && document.body.getAttribute('data-authenticated') === '1';
    var statusEl = $('[data-mobile-notif-status]');
    var enableBtn = $('[data-enable-mobile-notif]');
    var testBtn = $('[data-test-mobile-notif]');
    var hintEl = $('[data-mobile-notif-hint]');
    var toastRegion = $('[data-notif-toast-region]');

    function showSystemNotification(title, body, url, tag) {
      if (!('Notification' in window) || Notification.permission !== 'granted') return Promise.resolve(false);
      var opts = {
        body: body,
        icon: '/images/logo-mark.png',
        badge: '/images/logo-mark.png',
        tag: tag || 'mandato-alert',
        data: { url: url || '/notifications' },
      };
      if ('serviceWorker' in navigator) {
        return navigator.serviceWorker.ready.then(function (reg) {
          if (reg && reg.showNotification) return reg.showNotification(title, opts).then(function () { return true; });
          new Notification(title, opts);
          return true;
        }).catch(function () {
          try { new Notification(title, opts); return true; } catch (e) { return false; }
        });
      }
      try { new Notification(title, opts); return Promise.resolve(true); } catch (e) { return Promise.resolve(false); }
    }

    function updateUiStatus() {
      if (!statusEl) return;
      if (!('Notification' in window)) {
        statusEl.textContent = 'Alertes dans l\u2019application uniquement';
        if (hintEl) hintEl.textContent = 'Votre navigateur ne prend pas en charge les notifications système ; les alertes restent visibles dans le centre de notifications et en haut de l\u2019écran.';
        return;
      }
      var perm = Notification.permission;
      if (perm === 'granted') {
        statusEl.className = 'badge badge--success badge--sm';
        statusEl.textContent = 'Activées sur cet appareil';
        if (enableBtn) enableBtn.hidden = true;
        if (testBtn) testBtn.hidden = false;
        if (hintEl) hintEl.textContent = 'Vous recevrez les alertes directement sur votre téléphone.';
      } else if (perm === 'denied') {
        statusEl.className = 'badge badge--warning badge--sm';
        statusEl.textContent = 'Bloquées dans le navigateur';
        if (enableBtn) enableBtn.hidden = true;
        if (testBtn) testBtn.hidden = true;
        if (hintEl) hintEl.textContent = 'Autorisez les notifications pour ce site dans les réglages de votre navigateur ou téléphone pour recevoir les alertes.';
      } else {
        statusEl.className = 'badge badge--info badge--sm';
        statusEl.textContent = 'Non activées';
        if (enableBtn) enableBtn.hidden = false;
        if (testBtn) testBtn.hidden = true;
        if (hintEl) hintEl.textContent = 'Sur iPhone/iPad, ajoutez d\u2019abord Mandato à l\u2019écran d\u2019accueil via Partager si le bouton n\u2019apparaît pas.';
      }
    }

    if (enableBtn) {
      enableBtn.addEventListener('click', function () {
        if (!('Notification' in window)) return;
        Notification.requestPermission().then(function (perm) {
          updateUiStatus();
          if (perm === 'granted') {
            showSystemNotification('Mandato', 'Les notifications mobiles sont maintenant activées.', '/notifications', 'mandato-welcome');
          }
        });
      });
    }
    if (testBtn) {
      testBtn.addEventListener('click', function () {
        showSystemNotification('Mandato — Test', 'Votre téléphone reçoit bien les alertes de suivi.', '/notifications', 'mandato-test');
      });
    }
    updateUiStatus();

    if (!authed) return;

    function updateBadges(count) {
      $$('[data-notif-badge]').forEach(function (el) {
        el.textContent = count > 99 ? '99+' : String(count);
        el.hidden = count <= 0;
      });
    }

    function showToast(item) {
      if (!toastRegion) return;
      toastRegion.textContent = '';
      var box = document.createElement('div');
      box.className = 'notif-toast';
      var title = document.createElement('p');
      title.className = 'notif-toast__title';
      title.textContent = item.subject;
      var body = document.createElement('p');
      body.className = 'notif-toast__body';
      body.textContent = item.body;
      var actions = document.createElement('div');
      actions.className = 'notif-toast__actions';
      var link = document.createElement('a');
      link.className = 'btn btn--secondary btn--sm';
      link.href = item.url || '/notifications';
      link.textContent = 'Voir';
      var closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'btn btn--ghost btn--sm';
      closeBtn.textContent = 'Fermer';
      closeBtn.addEventListener('click', function () { toastRegion.textContent = ''; });
      actions.appendChild(link);
      actions.appendChild(closeBtn);
      box.appendChild(title);
      box.appendChild(body);
      box.appendChild(actions);
      toastRegion.appendChild(box);
    }

    var STORAGE_KEY = 'mandato_last_notif_id';
    function poll() {
      if (document.hidden || !navigator.onLine) return;
      fetch('/api/notifications/non-lues', { headers: { Accept: 'application/json' }, credentials: 'same-origin' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (data) {
          if (!data || typeof data.count !== 'number') return;
          updateBadges(data.count);
          if (!data.items || !data.items.length) return;
          var latest = data.items[0];
          var lastSeen = 0;
          try { lastSeen = Number(localStorage.getItem(STORAGE_KEY) || 0); } catch (e) { /* ignoré */ }
          if (latest.id > lastSeen) {
            try { localStorage.setItem(STORAGE_KEY, String(latest.id)); } catch (e) { /* ignoré */ }
            if (lastSeen > 0) {
              showToast(latest);
              showSystemNotification(latest.subject, latest.body, latest.url, 'mandato-' + latest.id);
            }
          }
        })
        .catch(function () { /* silencieux hors ligne */ });
    }

    poll();
    window.setInterval(poll, 30000);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) poll();
    });
  }

  /* ------------------------------------------------------------------
   * 13. Recherche rapide mobile + popups d'aide et de détail service
   * ------------------------------------------------------------------ */
  function initHeaderSearchAndDialogs() {
    var toggleBtn = $('[data-mobile-search-toggle]');
    var drawer = $('[data-mobile-search-drawer]');
    var closeSearchBtn = $('[data-mobile-search-close]');
    var searchInput = drawer ? $('#mobile-header-q', drawer) : null;

    function setSearchOpen(open) {
      if (!drawer || !toggleBtn) return;
      drawer.hidden = !open;
      toggleBtn.setAttribute('aria-expanded', String(open));
      if (open && searchInput) searchInput.focus();
      else if (!open) toggleBtn.focus();
    }

    if (toggleBtn && drawer) {
      toggleBtn.addEventListener('click', function () {
        setSearchOpen(drawer.hidden);
      });
    }
    if (closeSearchBtn) {
      closeSearchBtn.addEventListener('click', function () { setSearchOpen(false); });
    }
    if (drawer) {
      drawer.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') setSearchOpen(false);
      });
    }

    function openDialog(dlg) {
      if (!dlg) return;
      if (typeof dlg.showModal === 'function') dlg.showModal();
      else dlg.setAttribute('open', '');
    }
    function closeDialog(dlg) {
      if (!dlg) return;
      if (typeof dlg.close === 'function' && dlg.open) dlg.close();
      else dlg.removeAttribute('open');
    }

    $$('.mandato-dialog').forEach(function (dlg) {
      dlg.addEventListener('click', function (e) {
        if (e.target === dlg || e.target.closest('[data-dialog-close]')) closeDialog(dlg);
      });
    });

    var helpDialog = $('[data-help-dialog]');
    $$('[data-help-open]').forEach(function (btn) {
      btn.addEventListener('click', function () { openDialog(helpDialog); });
    });

    var svcDialog = $('[data-service-dialog]');
    if (svcDialog) {
      var elCat = $('[data-svc-category]', svcDialog);
      var elName = $('[data-svc-name]', svcDialog);
      var elSummary = $('[data-svc-summary]', svcDialog);
      var elPrices = $('[data-svc-prices]', svcDialog);
      var elAdminNote = $('[data-svc-admin-note]', svcDialog);
      var elDelays = $('[data-svc-delays]', svcDialog);
      var elDocs = $('[data-svc-docs]', svcDialog);
      var elCta = $('[data-svc-cta]', svcDialog);

      function addRow(parent, label, value, cls) {
        if (!value) return;
        var row = document.createElement('div');
        if (cls) row.className = cls;
        var dt = document.createElement('dt');
        dt.textContent = label;
        var dd = document.createElement('dd');
        dd.textContent = value;
        row.appendChild(dt);
        row.appendChild(dd);
        parent.appendChild(row);
      }

      $$('[data-service-tile]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var d = btn.dataset;
          if (elCat) elCat.textContent = d.category || '';
          if (elName) elName.textContent = d.name || '';
          if (elSummary) elSummary.textContent = d.summary || '';
          if (elPrices) {
            elPrices.textContent = '';
            addRow(elPrices, 'Honoraires Mandato', d.fee, 'price__row');
            if (d.express) addRow(elPrices, 'Supplément Express', '+ ' + d.express, 'price__row');
            if (d.travel) addRow(elPrices, 'Déplacement / collecte (si à domicile)', '≈ ' + d.travel, 'price__row');
            addRow(elPrices, 'Frais administratifs (timbres, débours)', d.adminFees && d.adminFees !== 'Aucun' ? '≈ ' + d.adminFees : 'Aucun', 'price__row price__row--fees');
          }
          if (elAdminNote) {
            elAdminNote.textContent = d.adminNote || '';
            elAdminNote.hidden = !d.adminNote;
          }
          if (elDelays) {
            elDelays.textContent = '';
            addRow(elDelays, 'Délai standard', d.delay);
            if (d.delayExpress) addRow(elDelays, 'Délai Express', d.delayExpress);
          }
          if (elDocs) {
            elDocs.textContent = '';
            (d.docs || '').split('|').filter(Boolean).forEach(function (item) {
              var li = document.createElement('li');
              li.textContent = item;
              elDocs.appendChild(li);
            });
          }
          if (elCta) elCta.setAttribute('href', '/nouvelle-demande?service=' + encodeURIComponent(d.slug || ''));
          openDialog(svcDialog);
        });
      });
    }
  }

  /* ---------- 9. Cartes rétractables (agrandir / rétracter) ---------- */
  function initCollapsibleCards() {
    var cards = $$('[data-collapsible-card]');
    if (!cards.length) return;

    // Affiche la barre de contrôle globale uniquement lorsque JS est actif
    $$('[data-cards-controls]').forEach(function (bar) { bar.hidden = false; });

    $$('[data-cards-expand]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        cards.forEach(function (card) { card.open = true; });
      });
    });

    $$('[data-cards-collapse]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        cards.forEach(function (card) { card.open = false; });
      });
    });

    function openTargetCard(hash) {
      if (!hash || hash.length < 2) return;
      var target = document.getElementById(hash.slice(1));
      if (!target) return;
      var card = target.matches('[data-collapsible-card]') ? target : target.closest('[data-collapsible-card]');
      if (card) card.open = true;
    }

    openTargetCard(window.location.hash);
    window.addEventListener('hashchange', function () { openTargetCard(window.location.hash); });

    document.addEventListener('click', function (e) {
      var link = e.target.closest('a[href^="#"]');
      if (!link) return;
      openTargetCard(link.getAttribute('href'));
    });
  }

  /* ---------- 10. Panneaux repliables avec bouton Annuler (Utilisateurs) ---------- */
  function initCollapsiblePanels() {
    function setPanelState(panelId, isOpen) {
      var panel = document.getElementById(panelId);
      if (!panel) return;
      panel.setAttribute('data-collapsible-panel', isOpen ? 'open' : 'collapsed');
      $$('[data-panel-toggle="' + panelId + '"]').forEach(function (btn) {
        btn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      });
    }

    $$('[data-panel-toggle]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var panelId = btn.getAttribute('data-panel-toggle');
        var panel = document.getElementById(panelId);
        if (!panel) return;
        var nextOpen = panel.getAttribute('data-collapsible-panel') !== 'open';
        setPanelState(panelId, nextOpen);
        if (nextOpen) {
          var firstInput = panel.querySelector('input:not([type="hidden"]), select, textarea');
          if (firstInput) firstInput.focus();
        }
      });
    });

    $$('[data-panel-cancel]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var panelId = btn.getAttribute('data-panel-cancel');
        var panel = document.getElementById(panelId);
        if (panel) {
          var form = panel.querySelector('form');
          if (form) form.reset();
        }
        setPanelState(panelId, false);
        var trigger = $('[data-panel-toggle="' + panelId + '"]');
        if (trigger) trigger.focus();
      });
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    initNetworkAndPwa();
    initMobileNotifications();
    initHeaderSearchAndDialogs();
    initNav();
    initAccordions();
    initCollapsibleCards();
    initCollapsiblePanels();
    initServiceFilter();
    initFileInputs();
    initSimpleForms();
    initWizard();
    initUtilities();
    initAutofocus();
  });

  // Resynchronise les jetons CSRF si l'utilisateur revient en arrière sur mobile (bfcache)
  window.addEventListener('pageshow', function (event) {
    if (!event.persisted) return;
    var inputs = $$('input[name="_csrf"]');
    if (!inputs.length) return;
    fetch('/api/csrf', { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data || !data.csrfToken) return;
        inputs.forEach(function (inp) { inp.value = data.csrfToken; });
      })
      .catch(function () { /* ignoré hors ligne */ });
  });
})();
