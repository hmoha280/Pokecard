# CardPulse

Site personnel de suivi de cartes Pokémon et Riftbound, en français. Il fonctionne sur GitHub Pages sans clé API, sans compte fournisseur et sans crédits à acheter.

## Sources de données

- **Pokémon — TCGdex** : catalogue de cartes, images, extensions, visuels de boosters quand disponibles et prix Cardmarket en euros. API publique : https://tcgdex.dev/
- **Riftbound — RiftHunt** : catalogue, images, prix Cardmarket en euros et historique quotidien. API communautaire publique : https://rifthunt.com/api/

RiftHunt est un projet indépendant et non officiel ; il n'est ni créé, ni approuvé, ni sponsorisé par Riot Games. Les données et images Riftbound restent soumises aux règles de contenu fan de Riot.

## Lancer le site

1. Décompresse l'archive.
2. Ouvre `index.html` dans un navigateur, ou publie les quatre fichiers à la racine d'un dépôt GitHub.
3. Dans GitHub, ouvre **Settings → Pages**, sélectionne **Deploy from a branch**, puis `main` et `/ (root)`.

Aucune configuration de clé API n'est nécessaire. Les appels se font directement depuis le navigateur vers les API publiques.

## Fonctionnement du radar

- **Pokémon** : CardPulse récupère un échantillon de cartes des extensions récentes et compare la moyenne Cardmarket des 7 derniers jours à celle des 30 derniers jours. Une valeur négative indique que la moyenne récente est inférieure à la moyenne mensuelle ; ce n'est pas une prédiction.
- **Riftbound** : CardPulse charge les exports publics de RiftHunt et compare les derniers points de l'historique Cardmarket à ceux d'environ 7 jours auparavant.
- Les prix sont exprimés en euros et peuvent être absents pour certaines cartes, variantes ou finitions.
- Le cache local dure 24 heures. Le bouton **Actualiser** force une nouvelle lecture. Les fournisseurs mettent généralement à jour les prix une fois par jour : actualiser le site ne force pas une nouvelle cotation chez Cardmarket.
- La watchlist et la collection virtuelle sont conservées dans le stockage local du navigateur.

## Boosters et simulation

La page Boosters affiche les visuels de boosters que TCGdex associe aux extensions et permet une simulation de cinq cartes à partir de la liste de l'extension. La simulation est purement virtuelle et ne reproduit pas les probabilités officielles.

**Limite importante :** TCGdex n'est pas un catalogue complet de produits scellés. Il ne garantit pas les prix ni les visuels de displays, Elite Trainer Box, coffrets, tins ou bundles. Les visuels de boosters ne sont affichés que lorsque la source les fournit. Certaines extensions spéciales ou récentes peuvent donc manquer.

## Limites et utilisation raisonnable

- Ces API sont publiques et ne demandent pas de clé ni de crédits, mais cela ne signifie pas qu'un volume illimité de requêtes est garanti. Le cache de 24 heures et les appels groupés limitent la charge ; évite les actualisations répétées.
- Les prix sont indicatifs, pas des garanties de vente ou de revente. La langue, l'état, la finition, les frais de livraison et la disponibilité influencent le prix réel.
- Les boutiques belges et leurs stocks ne sont pas connectés à CardPulse.
- CardPulse est un projet indépendant, non affilié à Pokémon, Riot Games, Cardmarket, TCGdex ou RiftHunt.

## Scanner de cartes

L'onglet **Scanner** permet de prendre une photo avec la caméra du téléphone ou d'importer une image. La reconnaissance du texte utilise Tesseract.js dans le navigateur ; vérifie toujours le nom détecté avant la recherche. La carte est recherchée dans TCGdex (Pokémon) ou RiftHunt (Riftbound). CardPulse affiche le prix Cardmarket fourni par la source lorsqu'il est disponible et des liens de recherche vers Cardmarket, CardTrader, eBay, TCGplayer et Google Shopping.

Les autres sites sont ouverts dans un nouvel onglet : leurs prix ne sont pas récupérés ni comparés automatiquement, car ils ne proposent pas tous une API publique gratuite. Vérifie la langue, l'édition, le numéro, l'état, la finition et les frais de livraison avant toute comparaison. Le module OCR est chargé depuis jsDelivr et nécessite une connexion internet. La photo est traitée dans le navigateur.
