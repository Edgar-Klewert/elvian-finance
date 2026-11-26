-- Preço de mercado no momento da cotação. Em ativos acompanhados pelo valor, o valor informado
-- é corrigido pela variação entre este preço e o preço atual.
ALTER TABLE "PriceQuote" ADD COLUMN "refPrice" DECIMAL(28,10);
