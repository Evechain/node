import { siteHeader } from "../../components/site-header.js";
import { siteFooter } from "../../components/site-footer.js";

const headerMount = document.querySelector("[data-site-header]");
const footerMount = document.querySelector("[data-site-footer]");
if (headerMount) headerMount.innerHTML = siteHeader(document.body.dataset.page || "home");
if (footerMount) footerMount.innerHTML = siteFooter();

const toggle = document.querySelector(".menu-toggle");
const nav = document.querySelector("#site-navigation");
if (toggle && nav) {
  toggle.addEventListener("click", () => {
    const open = toggle.getAttribute("aria-expanded") === "true";
    toggle.setAttribute("aria-expanded", String(!open));
    nav.classList.toggle("is-open", !open);
  });
  nav.addEventListener("click", event => {
    if (event.target.closest("a")) {
      toggle.setAttribute("aria-expanded", "false");
      nav.classList.remove("is-open");
    }
  });
}
