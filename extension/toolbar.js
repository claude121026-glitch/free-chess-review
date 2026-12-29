// The toolbar button: opens the game on screen, or the site itself on any other page.
importScripts('link.js');

chrome.action.onClicked.addListener(tab => {
  chrome.tabs.create({ url: (tab.url && gameLink(tab.url)) || SITE, index: tab.index + 1 });
});
