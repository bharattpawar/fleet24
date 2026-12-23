import '@testing-library/jest-dom';

// jsdom has no modal support: treat an open <dialog> as visible, as a browser does.
if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
}
