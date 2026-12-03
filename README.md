# 📈 Alertes CAC 40 — l'appli sur ton téléphone

> **Dans l'appli** : 154 valeurs (CAC 40, SBF 120, grandes actions mondiales, ETF, or, pétrole, crypto, indices), graphiques 1 jour → 1 an, portefeuille avec courbe et dividendes, actualités, agenda des résultats et dividendes, alertes (prix, variation du jour ou sur 5 jours, plus haut/bas sur 1 an, plus/moins-value).

Une petite application à installer sur ton téléphone (iPhone ou Android) qui :

- affiche les **40 valeurs du CAC 40** et l'indice ;
- suit **tes actions** (quantité, prix de revient, plus ou moins-value) ;
- t'envoie une **notification sur le téléphone** (et un e-mail si tu veux) quand une de tes alertes se déclenche.

**Ton ordinateur peut être éteint, et ton téléphone ne fait rien en arrière-plan.** C'est GitHub qui vérifie les cours toutes les 15 minutes pendant la séance (9h00–17h30, du lundi au vendredi). Ton téléphone ne fait que recevoir la notification, comme pour un SMS, donc ça ne consomme pas de batterie.

```
 GitHub (gratuit, 24h/24)                         Ton téléphone
 ┌──────────────────────────────┐   notification   ┌──────────────────┐
 │ toutes les 15 min en séance :│ ───────────────► │ appli ntfy  🔔   │
 │  1. récupère les cours       │                  │                  │
 │  2. vérifie tes alertes      │   cours à jour   │ appli CAC 40  📈 │
 │  3. prévient si besoin       │ ───────────────► │ (écran d'accueil)│
 └──────────────────────────────┘                  └──────────────────┘
```

---

## Ce qu'il te faut

- Un **ordinateur**, uniquement pour l'installation (environ 20 minutes, une seule fois).
- Un **compte GitHub** gratuit.
- Ton **téléphone**, avec l'appli gratuite **ntfy** (App Store ou Play Store).

> 💡 Dans ce guide, remplace `TONPSEUDO` par ton nom d'utilisateur GitHub.

---

## Étape 1 — Créer ton compte GitHub

1. Va sur **https://github.com/signup**.
2. Saisis ton e-mail, un mot de passe et un nom d'utilisateur (ton `TONPSEUDO`, par exemple `jean-dupont`).
3. Valide ton e-mail avec le code reçu. Le plan **Free** suffit largement.

---

## Étape 2 — Créer ton dépôt (le « dossier » de l'appli)

1. Une fois connecté, clique en haut à droite sur **+** puis **New repository**.
2. **Repository name** : `alertes-cac40`
3. Coche **Public**.
   *Pourquoi public ?* Le site et les vérifications automatiques sont gratuits pour un dépôt public. **Rien de personnel n'est publié** : tes alertes, ton prix de revient, ton nom de canal de notification et ton e-mail sont rangés dans des **secrets** que personne ne peut lire, pas même en regardant le code.
4. Ne coche **rien d'autre**, puis clique sur **Create repository**.

---

## Étape 3 — Envoyer les fichiers

### 3a. Les fichiers principaux

1. Sur ton ordinateur, **dézippe** `alertes-cac40.zip`.
2. Sur la page de ton nouveau dépôt, clique sur le lien **« uploading an existing file »**.
3. Ouvre le dossier dézippé et **glisse-dépose** dans la page :
   - le dossier `docs`
   - le dossier `scripts`
   - le fichier `README.md`
   - le fichier `workflow-a-copier.yml`
4. En bas, clique sur **Commit changes**.

### 3b. Le fichier qui lance les vérifications automatiques

Ce fichier doit être rangé dans un dossier spécial, `.github/workflows`, qu'on crée directement sur le site :

1. Sur la page du dépôt, clique sur **Add file** → **Create new file**.
2. Dans la case du nom, tape exactement : `.github/workflows/alertes.yml`
   (les `/` créent les dossiers tout seuls).
3. Sur ton ordinateur, ouvre `workflow-a-copier.yml` avec le Bloc-notes (Windows) ou TextEdit (Mac), **sélectionne tout**, **copie**, puis **colle** dans la grande zone de texte de GitHub.
4. Clique sur **Commit changes…** puis encore sur **Commit changes**.

✅ Ton dépôt contient maintenant : `.github`, `docs`, `scripts`, `README.md` et `workflow-a-copier.yml`.

---

## Étape 4 — Mettre l'appli en ligne (GitHub Pages)

1. Dans ton dépôt, clique sur **Settings** (⚙, en haut).
2. Dans le menu de gauche, clique sur **Pages**.
3. Sous **Build and deployment**, pour **Source**, choisis **GitHub Actions**.
4. C'est tout : l'appli sera publiée à chaque vérification (étape 6), à l'adresse
   **`https://TONPSEUDO.github.io/alertes-cac40/`**

---

## Étape 5 — Les notifications sur ton téléphone (ntfy)

1. Installe l'appli gratuite **ntfy** sur ton téléphone (App Store ou Google Play).
2. Sur ton téléphone, ouvre l'adresse de ton appli (étape 4) et va dans l'onglet **Réglages**. Un **nom secret** y est proposé, par exemple `cac40-k7m2xq9p4hzr`. Touche **Copier**.
   *Garde ce nom secret : quelqu'un qui le connaît pourrait lire tes notifications.*
3. Dans l'appli **ntfy**, touche **+** (s'abonner), colle le nom, laisse le serveur par défaut (`ntfy.sh`) et valide. Si le téléphone le demande, **autorise les notifications**.
4. Sur ton ordinateur, dans ton dépôt GitHub : **Settings** → **Secrets and variables** → **Actions** → bouton vert **New repository secret** :
   - **Name** : `NTFY_TOPIC`
   - **Secret** : le même nom secret (ex. `cac40-k7m2xq9p4hzr`)
   - Clique sur **Add secret**.

### (Facultatif) Recevoir aussi un e-mail

Crée trois secrets de plus, de la même façon :

| Nom du secret   | Ce qu'il faut mettre                                         |
|-----------------|--------------------------------------------------------------|
| `MAIL_USER`     | ton adresse Gmail qui envoie (ex. `moi@gmail.com`)           |
| `MAIL_PASSWORD` | un **mot de passe d'application** Gmail (voir ci-dessous)    |
| `MAIL_TO`       | l'adresse qui reçoit les alertes (ça peut être la même)      |

**Obtenir un mot de passe d'application Gmail :** active la **validation en deux étapes** sur ton compte Google, puis va sur **https://myaccount.google.com/apppasswords**, crée-en un nommé « Alertes CAC 40 » et copie le code de 16 lettres. Ce n'est pas ton vrai mot de passe, et tu peux le supprimer à tout moment.
*Autre fournisseur que Gmail ?* Ajoute aussi `SMTP_HOST` (par exemple `smtp.orange.fr` ou `smtp.free.fr`) et `SMTP_PORT` (`465`).

---

## Étape 6 — Premier lancement et test 🚀

1. Dans ton dépôt, clique sur l'onglet **Actions**.
2. Si GitHub affiche un message pour activer les workflows, clique sur le bouton vert pour les activer (*I understand my workflows, go ahead and enable them*).
3. À gauche, clique sur **Alertes CAC 40**, puis à droite sur **Run workflow** → laisse la case de test cochée → **Run workflow**.
4. Après 30 à 60 secondes, une ligne avec une **coche verte ✅** apparaît.
5. 📱 Tu reçois sur ton téléphone la notification **« ✅ Test – Alertes CAC 40 »**, plus l'e-mail si tu l'as configuré.
6. Recharge ton appli : les cours du CAC 40 s'affichent.

> En cas de croix rouge ❌ : clique dessus, puis sur **verifier**, pour lire le message d'erreur (voir le **Dépannage** plus bas).

À partir de maintenant, GitHub lance la vérification **tout seul toutes les 15 minutes pendant la séance**. Tu n'as plus rien à faire.

---

## Étape 6 bis — Vérifications régulières garanties (cron-job.org) ⏱

GitHub lance parfois les vérifications automatiques avec beaucoup de retard, voire jamais sur un compte récent. La solution fiable est de faire appuyer sur « Run workflow » par le service gratuit **cron-job.org**.

1. **Créer une clé GitHub** : va sur https://github.com/settings/personal-access-tokens/new. Nom `cron CAC40`, expiration 1 an. **Only select repositories** → `alertes-cac40`. Clique sur **Add permissions** → **Actions** → **Read and write**. Puis **Generate token**, et copie la clé `github_pat_…` avec le bouton 📋.
2. **Sur https://cron-job.org** (compte gratuit, fuseau Europe/Paris), clique sur **Create cronjob** et remplis :
   - **URL** : `https://api.github.com/repos/TONPSEUDO/alertes-cac40/actions/workflows/alertes.yml/dispatches`
   - **Calendrier** → Personnalisé : `*/10 9-21 * * 1-5` (toutes les 10 min, de 9h à 21h50, en semaine, pour suivre aussi les actions américaines)
   - **Avancé** → méthode **POST**, avec ces en-têtes :
     - `Authorization: Bearer github_pat_…`
     - `Accept: application/vnd.github+json`
     - `Content-Type: application/json`
   - **Corps de la demande** : `{"ref":"main","inputs":{"test":"false"}}`
3. Clique sur **Test de fonctionnement**. La réponse doit être **204**. Clique ensuite sur **Créer**.

> La clé expire au bout d'un an : régénère-la (Regenerate token) et recolle-la dans cron-job.org.

---

## Étape 7 — Installer l'appli sur ton téléphone

**iPhone** : ouvre l'adresse de ton appli dans **Safari**, touche **Partager** (le carré avec une flèche vers le haut), puis **« Sur l'écran d'accueil »** → **Ajouter**.

**Android** : ouvre l'adresse dans **Chrome**, touche le menu **⋮** puis **« Installer l'application »** (ou « Ajouter à l'écran d'accueil »).

Une icône **CAC 40** apparaît sur ton écran d'accueil, et l'appli s'ouvre en plein écran.

---

## Étape 8 — Créer tes alertes

1. Dans l'onglet **Marché** :
   - touche **☆** pour ajouter une action à « Mes actions » (quantité et prix de revient facultatifs) ;
   - touche **🔔** pour créer une alerte.
2. Choisis le type d'alerte :
   - le cours **dépasse** ou **passe sous** un prix ;
   - la **hausse** ou la **baisse du jour** dépasse un pourcentage ;
   - ta **plus-value** ou **moins-value** dépasse un pourcentage (calculé avec ton prix de revient).
3. **Envoie tes alertes à GitHub.** Un encadré jaune apparaît dans l'onglet **Alertes** :
   1. Touche **1. Copier mes alertes**.
   2. Touche **2. Ouvrir GitHub** (connecte-toi si besoin).
      - **La première fois** : **New repository secret** → Name `ALERTES` → colle dans Secret → **Add secret**.
      - **Les fois suivantes** : clique sur le crayon ✎ à côté de `ALERTES` → colle → **Update secret**.
   3. Reviens dans l'appli et touche **3. C'est fait ✓**.

Au plus tard 15 minutes après (pendant la séance), chaque alerte passe à **« Surveillée par GitHub ✓ »**.

> 🔁 Une alerte « une seule fois » qui s'est déclenchée affiche **✓ Déclenchée**. Touche **↻** pour la réarmer, puis renvoie tes alertes à GitHub.
> À chaque modification (ajout, suppression, prix de revient), le point jaune sur l'onglet 🔔 te rappelle de renvoyer tes alertes.

---

## Inviter quelqu'un sur TON appli 👥

Ton invité utilise la même adresse que toi et crée **ses propres alertes**. Il reçoit **ses propres notifications**, et il met à jour ses alertes **lui-même**. Tu n'as à intervenir qu'une seule fois. Tu peux inviter jusqu'à 5 personnes.

> Ses alertes sont rangées dans un fichier `alertes/<prénom>.txt` du dépôt, **chiffré** : sans sa clé, c'est illisible, même si le dépôt est public.

### Toi, le propriétaire : l'inviter sur le dépôt
1. Dans ton dépôt : **Settings** → **Collaborators** → **Add people**.
2. Tape son nom d'utilisateur GitHub (il doit avoir créé un compte gratuit), puis **Add to repository**.
3. Il reçoit une invitation par e-mail qu'il doit **accepter**.

### Lui, l'invité : configurer l'appli
1. Il ouvre l'adresse de l'appli (`https://TONPSEUDO.github.io/alertes-cac40/`) sur son téléphone et l'installe sur l'écran d'accueil (étape 7).
2. Il va dans **Réglages** → **Mon profil** et coche **« Je suis invité sur ce dépôt »**. Il indique son **prénom** (sans accent ni espace) et, s'il le souhaite, son **e-mail**.
3. Il installe l'appli **ntfy**, touche **+** et s'abonne au **nom secret** affiché (bouton Copier).
4. Il touche **Copier ma fiche** et te l'envoie (SMS, WhatsApp…).

### Toi : enregistrer sa fiche (une seule fois)
1. **Settings** → **Secrets and variables** → **Actions** → **New repository secret**.
2. **Name** : `AMI1` (puis `AMI2`, `AMI3`… pour les invités suivants).
3. **Secret** : colle sa fiche, qui commence par `{"nom":`. Clique sur **Add secret**.

### Lui : créer et envoyer ses alertes
1. Il crée ses alertes dans l'appli. L'encadré jaune apparaît dans l'onglet 🔔.
2. Il touche **1. Copier mes alertes** (le texte est chiffré et commence par `CAC40v1:`).
3. Il touche **2. Créer mon fichier** la première fois, puis **2. Ouvrir mon fichier** les fois suivantes. GitHub s'ouvre, et il doit être connecté à son compte.
   - **La première fois** : le nom du fichier est déjà rempli. Il colle le texte dans la grande zone, puis touche **Commit changes** (deux fois).
   - **Les fois suivantes** : il **efface tout** l'ancien texte, colle le nouveau, puis touche **Commit changes** (deux fois).
4. Il revient dans l'appli et touche **3. C'est fait ✓**.

Ses alertes sont surveillées dès la vérification suivante. Il reçoit aussi le récap de clôture et les alertes « gros mouvement » sur son téléphone.

> ⚠ En tant que collaborateur, ton invité peut aussi modifier le code du dépôt. N'invite que des personnes de confiance.
> 💾 La clé de l'invité est stockée sur son téléphone. S'il change de téléphone, il doit d'abord faire **Réglages → Copier la sauvegarde**, puis **Restaurer** sur le nouveau. Sinon, il refait sa fiche et tu remplaces le secret `AMI…`.

---

## Partager l'appli 🤝

Chaque personne a besoin de **sa propre copie**, parce que les alertes et les notifications sont personnelles.

**Toi (une seule fois)** : dans ton dépôt → **Settings** → **General** → coche **Template repository**.

**Tes amis** :
1. Ils créent un compte GitHub (étape 1).
2. Ils ouvrent ton dépôt : `https://github.com/TONPSEUDO/alertes-cac40`.
3. Ils cliquent sur le bouton vert **Use this template** → **Create a new repository** → nom `alertes-cac40`, **Public** → **Create repository**.
4. Ils suivent ensuite **les étapes 4 à 8** de ce guide. Les étapes 2 et 3 sont déjà faites grâce au modèle, et ce guide s'affiche directement sur la page de leur dépôt.

> Ils peuvent aussi simplement ouvrir **ton** adresse d'appli pour voir les cours, mais ils ne recevraient pas de notifications (ce sont les tiennes).

---

## Qu'est-ce qui est public, qu'est-ce qui est privé ?

| Public (visible sur internet)          | Privé (secrets GitHub ou ton téléphone)              |
|----------------------------------------|------------------------------------------------------|
| le code de l'appli                     | tes alertes et seuils (`ALERTES`) ; celles des invités sont chiffrées dans `alertes/` |
| les cours du CAC 40                    | tes prix de revient                                  |
| l'heure des vérifications              | ton nom de canal ntfy (`NTFY_TOPIC`)                 |
|                                        | ton e-mail et ton mot de passe d'application         |
|                                        | tes quantités d'actions (restent sur le téléphone)   |

---

## Dépannage

**Pas de notification de test.** Vérifie que le nom dans l'appli ntfy est *exactement* le même que le secret `NTFY_TOPIC` (attention aux espaces). Vérifie aussi que les notifications de l'appli ntfy sont autorisées dans les réglages du téléphone. Sur iPhone, ouvre l'appli ntfy une fois après l'abonnement. Si ça ne marche toujours pas, configure l'e-mail en secours.

**Croix rouge ❌ dans Actions.** Clique dessus pour lire le message :
- « Trop peu de cours récupérés » : Yahoo n'a pas répondu, ça se règle en général tout seul au passage suivant.
- Erreur de *push* ou de *permission* : va dans **Settings** → **Actions** → **General** → **Workflow permissions**, choisis **Read and write permissions** → **Save**.
- « e-mail ÉCHEC 535 » : l'identifiant ou le mot de passe d'application est incorrect.

**L'appli affiche « Pas encore de cours ».** Lance une vérification à la main (étape 6). En dehors des heures de séance, l'appli garde les derniers cours connus.

**Les vérifications ont du retard.** C'est normal : GitHub peut décaler les lancements automatiques de quelques minutes, surtout aux heures chargées.

**E-mail de GitHub « scheduled workflow disabled ».** GitHub peut mettre en pause les tâches automatiques d'un dépôt resté longtemps sans activité. Va dans **Actions** → **Alertes CAC 40** → **Enable workflow**.

**Ajouter ou retirer une valeur** : modifie `docs/valeurs.json` (clique dessus → crayon ✎). Chaque ligne est `["SYMBOLE Yahoo Finance", "Nom affiché"]`. Le symbole se trouve sur finance.yahoo.com (ex. `MC.PA` pour LVMH).

**Le CAC 40 change de composition** (la prochaine révision est le 10 décembre 2026). Il suffit de mettre à jour le groupe « CAC 40 » dans `docs/valeurs.json`.

---

*Cours fournis par Yahoo Finance, avec environ 15 minutes de différé. Outil personnel d'information : ce n'est pas un conseil en investissement.*
