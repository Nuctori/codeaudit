public static class Receipt
{
    private static decimal Discount(decimal amount) => amount * 0.9m;

    public static int Checkout(decimal subtotal)
    {
        var net = Discount(subtotal);
        return Pricing.RoundCents(net);
    }

    public static int Preview(decimal subtotal) => Checkout(subtotal);
}
