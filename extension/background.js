// Opens the options page from the toolbar icon or the panel's "Rules" button.
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg && msg.type === 'openOptions' && sender.id === chrome.runtime.id) chrome.runtime.openOptionsPage();
});
