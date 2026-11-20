<?php

namespace App\Exceptions;

use App\Models\MeterReading;
use RuntimeException;

/** The customer already has a reading for that period; it is never overwritten. */
class ReadingConflict extends RuntimeException
{
    public function __construct(public readonly MeterReading $existing)
    {
        parent::__construct('Este suscriptor ya tiene una lectura registrada en ese periodo.');
    }
}
