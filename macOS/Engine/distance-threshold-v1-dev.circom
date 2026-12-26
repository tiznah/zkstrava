pragma circom 2.2.2;

include "circomlib/circuits/bitify.circom";
include "circomlib/circuits/comparators.circom";
include "circomlib/circuits/poseidon.circom";

// Knowledge of a qualifying private distance and salt, bound to a public wallet
// and chain. This does not authenticate a device, runner, or physical activity.
template DistanceThreshold() {
    signal input distanceMeters;
    signal input salt;
    signal input thresholdMeters;
    signal input recipient;
    signal input chainId;
    signal output commitment;

    component distanceBits = Num2Bits(32);
    distanceBits.in <== distanceMeters;
    component thresholdBits = Num2Bits(32);
    thresholdBits.in <== thresholdMeters;
    component recipientBits = Num2Bits(160);
    recipientBits.in <== recipient;
    component chainBits = Num2Bits(64);
    chainBits.in <== chainId;

    component thresholdIsZero = IsZero();
    thresholdIsZero.in <== thresholdMeters;
    thresholdIsZero.out === 0;
    component recipientIsZero = IsZero();
    recipientIsZero.in <== recipient;
    recipientIsZero.out === 0;
    component chainIsZero = IsZero();
    chainIsZero.in <== chainId;
    chainIsZero.out === 0;

    component thresholdInRange = LessEqThan(32);
    thresholdInRange.in[0] <== thresholdMeters;
    thresholdInRange.in[1] <== 1000000;
    thresholdInRange.out === 1;

    component qualifies = GreaterEqThan(32);
    qualifies.in[0] <== distanceMeters;
    qualifies.in[1] <== thresholdMeters;
    qualifies.out === 1;

    component distanceCommitment = Poseidon(4);
    distanceCommitment.inputs[0] <== distanceMeters;
    distanceCommitment.inputs[1] <== salt;
    distanceCommitment.inputs[2] <== recipient;
    distanceCommitment.inputs[3] <== chainId;
    commitment <== distanceCommitment.out;
}

// Circom public-signal order: [commitment, thresholdMeters, recipient, chainId].
component main { public [thresholdMeters, recipient, chainId] } = DistanceThreshold();
