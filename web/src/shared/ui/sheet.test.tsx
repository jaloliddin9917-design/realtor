import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "./sheet";

test("opens from its trigger as a named dialog and closes from SheetClose", async () => {
  render(
    <Sheet>
      <SheetTrigger>open</SheetTrigger>
      <SheetContent aria-describedby={undefined}>
        <SheetHeader><SheetTitle>Filtrlar</SheetTitle></SheetHeader>
        <SheetClose>done</SheetClose>
      </SheetContent>
    </Sheet>,
  );
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "open" }));
  expect(screen.getByRole("dialog", { name: "Filtrlar" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "done" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
