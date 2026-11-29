// UI words for the chart kit, in the site's three languages.
const COPY = {
  en: {
    claims: { observed: 'Observed', estimate: 'Estimate', forecast: 'Forecast', scenario: 'Scenario', target: 'Target', fact: 'Fact', context: 'Context' },
    viewData: 'View data', hideData: 'Hide data', downloadCsv: 'Download CSV', downloadJson: 'Download JSON',
    source: 'Source', filter: 'Filter rows', noRows: 'No rows match.', rows: 'rows',
    methodology: 'Methodology', basis: 'Basis', dataset: 'Dataset', version: 'Version', license: 'License', date: 'Data date',
    chartHelp: 'Use the left and right arrow keys to step through values.',
    signInToDownload: 'Sign in to download',
    downloadsHelp: 'Downloads are for members and approved access requests.',
    openLibrary: 'Open in Data Library',
  },
  fr: {
    claims: { observed: 'Observé', estimate: 'Estimation', forecast: 'Prévision', scenario: 'Scénario', target: 'Objectif', fact: 'Fait', context: 'Contexte' },
    viewData: 'Voir les données', hideData: 'Masquer les données', downloadCsv: 'Télécharger le CSV', downloadJson: 'Télécharger le JSON',
    source: 'Source', filter: 'Filtrer les lignes', noRows: 'Aucune ligne ne correspond.', rows: 'lignes',
    methodology: 'Méthodologie', basis: 'Fondement', dataset: 'Jeu de données', version: 'Version', license: 'Licence', date: 'Date des données',
    chartHelp: 'Utilisez les flèches gauche et droite pour parcourir les valeurs.',
    signInToDownload: 'Se connecter pour télécharger',
    downloadsHelp: 'Les téléchargements sont réservés aux membres et aux demandes d’accès approuvées.',
    openLibrary: 'Ouvrir dans la bibliothèque de données',
  },
  es: {
    claims: { observed: 'Observado', estimate: 'Estimación', forecast: 'Pronóstico', scenario: 'Escenario', target: 'Meta', fact: 'Hecho', context: 'Contexto' },
    viewData: 'Ver datos', hideData: 'Ocultar datos', downloadCsv: 'Descargar CSV', downloadJson: 'Descargar JSON',
    source: 'Fuente', filter: 'Filtrar filas', noRows: 'Ninguna fila coincide.', rows: 'filas',
    methodology: 'Metodología', basis: 'Fundamento', dataset: 'Conjunto de datos', version: 'Versión', license: 'Licencia', date: 'Fecha de los datos',
    chartHelp: 'Use las flechas izquierda y derecha para recorrer los valores.',
    signInToDownload: 'Inicie sesión para descargar',
    downloadsHelp: 'Las descargas son para miembros y solicitudes de acceso aprobadas.',
    openLibrary: 'Abrir en la biblioteca de datos',
  },
}

export default function vizCopy(language) {
  return COPY[language] || COPY.en
}
