//! Randomness the shuffles and the choice of the first player ask for.
//!
//! The game server passes an OS-seeded generator. Tests pass a fixed sequence.
//! The engine never reads the clock and never builds its own generator.

/// A source of uniform `u32` values.
///
/// Some values are drawn again so that every result is equally likely. A source that gives the
/// same number for ever can therefore keep a shuffle waiting for ever.
pub trait Rng {
    /// The next sample.
    fn next_u32(&mut self) -> u32;
}

// Human: 2³² is rarely a multiple of `len`, so the numbers at the very top would make the first results a little likelier. They are drawn again.
// Agent: CALLS next_u32 until a sample is below the largest multiple of `len`; no call for a `len` of 0 or 1; RETURNS an index in 0..len, or 0.
/// An index in `0..len`, each as likely as the others.
pub(crate) fn index_below(rng: &mut impl Rng, len: usize) -> usize {
    if len <= 1 {
        return 0;
    }
    let span = u32::try_from(len).unwrap_or(u32::MAX);
    let uneven = (u32::MAX % span + 1) % span;
    loop {
        let sample = rng.next_u32();
        if sample <= u32::MAX - uneven {
            return usize::try_from(sample % span).unwrap_or(0);
        }
    }
}

/// Put `items` in random order (Fisher–Yates).
pub(crate) fn shuffle<T>(rng: &mut impl Rng, items: &mut [T]) {
    for last in (1..items.len()).rev() {
        items.swap(last, index_below(rng, last + 1));
    }
}
