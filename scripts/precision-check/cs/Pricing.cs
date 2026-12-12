public static class Pricing
{
    public static int RoundCents(decimal value) => (int)decimal.Round(value * 100);

    // Not called: Receipt.Discount is a different declaration.
    public static decimal Discount(decimal value) => value;
}
