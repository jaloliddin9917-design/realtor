import { render, screen } from "@testing-library/react";
import { fork } from "effector";
import { Provider } from "effector-react";
import { SITE_LANGS } from "@/shared/config";
import { i18nReady } from "@/shared/i18n";
import { LanguageSwitch } from "./ui";

describe("LanguageSwitch", () => {
  beforeAll(() => i18nReady);

  it("offers the CRM's two languages by default", () => {
    render(<Provider value={fork()}><LanguageSwitch /></Provider>);
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["UZ", "RU"]);
  });

  it("adds Chinese where the public site asks for it", () => {
    render(<Provider value={fork()}><LanguageSwitch langs={SITE_LANGS} /></Provider>);
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["UZ", "RU", "中文"]);
  });
});
