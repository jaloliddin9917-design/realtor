import { render, screen } from "@testing-library/react";
import { PhotoFrame } from "./photo-frame";

describe("PhotoFrame", () => {
  it("shows a photo whole by default, over a blurred copy, never stretched", () => {
    const { container } = render(<PhotoFrame src="https://cdn.example/p.jpg" alt="1-rasm" className="aspect-[3/2]" />);
    const photo = screen.getByRole("img", { name: "1-rasm" });
    expect(photo).toHaveClass("object-contain", "max-h-full", "max-w-full");
    expect(photo).not.toHaveClass("size-full");
    const backdrop = container.querySelector('img[aria-hidden="true"]');
    expect(backdrop).toHaveClass("blur-2xl");
    expect(backdrop).toHaveAttribute("src", "https://cdn.example/p.jpg");
    expect(container.firstElementChild).toHaveClass("aspect-[3/2]");
  });

  it("fills the frame around the chosen point when the realtor framed it", () => {
    const { container } = render(<PhotoFrame src="https://cdn.example/p.jpg" alt="1-rasm" layout={{ fit: "cover", zoom: 1.5, x: 30, y: 70 }} />);
    expect(container.querySelectorAll("img")).toHaveLength(1);
    const photo = screen.getByRole("img", { name: "1-rasm" });
    expect(photo).toHaveClass("object-cover");
    expect(photo.style.objectPosition).toBe("30% 70%");
    expect(photo.style.transform).toBe("scale(1.5)");
    expect(photo.style.transformOrigin).toBe("30% 70%");
  });
});
